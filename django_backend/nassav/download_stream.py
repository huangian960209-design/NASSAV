"""Local library playback using the same byte-range transport as X videos."""

import re
from pathlib import Path

from django.conf import settings

from nassav import video_lookahead as lookahead
from nassav.api_utils import build_response
from nassav.xvideo.views import XVideoStreamView


def library_video_path(avid):
    if not re.fullmatch(r"[A-Za-z0-9_-]+", avid):
        return None
    path = Path(settings.VIDEO_DIR) / f"{avid.upper()}.mp4"
    return path if path.is_file() else None


class DownloadStreamView(XVideoStreamView):
    chunk_size = 256 * 1024

    async def _iter_window(self, path, start, end, session, avid, cue, epoch, wait):
        position = start
        iterator = self._iter_file(path, start, end - start + 1)
        try:
            async for chunk in iterator:
                if lookahead.slot_epoch(session, avid, cue) != epoch:
                    return
                if wait:
                    covered = await lookahead.wait_for_lookahead_coverage(
                        session,
                        avid,
                        position,
                        position + len(chunk) - 1,
                        cue_seconds=cue,
                    )
                    if covered != "covered":
                        return
                yield chunk
                position += len(chunk)
        finally:
            await iterator.aclose()

    def get(self, request, avid):
        path = library_video_path(avid)
        if path is None:
            return build_response(404, "影片不存在", None)
        response = self.stream_file(request, path)
        ahead = (
            lookahead.parse_lookahead_seconds(request.query_params.get("lookahead"))
            if hasattr(request, "query_params")
            else None
        )
        if not ahead or response.status_code not in (200, 206):
            return response
        duration = lookahead.video_duration_seconds(avid, path=path)
        if duration <= 0:
            return response
        size = path.stat().st_size
        start, end = 0, size - 1
        if response.status_code == 206:
            match = re.fullmatch(r"bytes (\d+)-(\d+)/\d+", response["Content-Range"])
            if match is None:
                return response
            start, end = int(match[1]), int(match[2])
        session = lookahead.session_key_from(request)
        cue = lookahead.parse_cue_seconds(request.query_params.get("cue"))
        decision = lookahead.prepare_lookahead_range(
            session,
            avid,
            size,
            duration,
            ahead,
            start,
            end,
            cue,
        )
        wait = decision.action == "wait"
        end = (
            lookahead.prefetch_slice_end(start, end, size, duration, ahead)
            if wait
            else decision.serve_end
        )
        epoch = lookahead.slot_epoch(session, avid, cue)
        response.streaming_content = self._iter_window(
            path, start, end, session, avid, cue, epoch, wait
        )
        response.status_code = 206
        response["Content-Range"] = f"bytes {start}-{end}/{size}"
        if wait:
            del response["Content-Length"]
        else:
            response["Content-Length"] = str(end - start + 1)
        return response


class DownloadLookaheadView(XVideoStreamView):
    """Advance the bounded stream window and release abandoned clips."""

    def post(self, request, avid):
        data = request.data if isinstance(request.data, dict) else {}
        session = lookahead.session_key_from(request)
        cue = lookahead.parse_cue_seconds(data.get("cue_seconds"))
        if data.get("release") is True:
            lookahead.abandon_lookahead(session, avid, cue)
            return build_response(200, "success", {"released": True})
        path = library_video_path(avid)
        if path is None:
            return build_response(404, "影片不存在", None)
        position = lookahead.finite_position(data.get("position_seconds"))
        if position is None:
            return build_response(400, "播放位置無效", None)
        duration = lookahead.video_duration_seconds(avid, path=path)
        if duration <= 0:
            return build_response(200, "success", {"enabled": False})
        ahead = lookahead.parse_lookahead_seconds(data.get("lookahead_seconds")) or 20
        start, end = lookahead.note_playhead(
            session, avid, path.stat().st_size, duration, ahead, position, cue
        )
        # Other slots include the next/previous clip already being prefetched.
        # Keep those warm; the client explicitly releases clips leaving its pool.
        return build_response(
            200, "success", {"enabled": True, "window_start": start, "window_end": end}
        )

    def delete(self, request, avid):
        lookahead.abandon_lookahead(
            lookahead.session_key_from(request),
            avid,
            lookahead.parse_cue_seconds(request.query_params.get("cue_seconds")),
        )
        return build_response(200, "success", None)
