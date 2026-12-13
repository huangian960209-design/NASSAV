// Patch the preserved entry bundle so LoginView renders the Netflix-style profile picker & first-time setup.
export function patchAuthSetup(code, { parse, moduleUrl }) {
  const marker = '/*nassav-auth-setup-addon*/'
  if (code.includes(marker)) return code

  const ast = parse(code, { sourceType: 'module' })
  const declarators = ast.program.body.flatMap((node) => node.declarations || [])

  const authApiDecl = declarators.find(
    (node) =>
      node.init?.type === 'ObjectExpression' &&
      node.init.properties.some((prop) => prop.key?.name === 'getSession') &&
      node.init.properties.some((prop) => prop.key?.name === 'login') &&
      code.slice(node.start, node.end).includes('/auth/session')
  )
  if (!authApiDecl) throw new Error('Cannot uniquely identify preserved authApi')

  const getSessionProp = authApiDecl.init.properties.find(
    (prop) => prop.key?.name === 'getSession'
  )
  const getSessionSource = code.slice(getSessionProp.start, getSessionProp.end)
  const axiosMatch = getSessionSource.match(/([A-Za-z_$][\w$]*)\.get\(\s*["']\/auth\/session["']/)
  if (!axiosMatch) throw new Error('Cannot identify axios client for authApi')
  const axiosName = axiosMatch[1]

  const sessionStoreDecl = declarators.find(
    (node) =>
      node.init?.type === 'CallExpression' &&
      node.init.arguments?.[0]?.type === 'StringLiteral' &&
      node.init.arguments[0].value === 'session' &&
      code.slice(node.start, node.end).includes('signIn')
  )
  if (!sessionStoreDecl) throw new Error('Cannot uniquely identify preserved session store')

  const loginViewDecl = declarators.find(
    (node) =>
      node.init?.type === 'ObjectExpression' &&
      node.init.properties.some(
        (prop) => prop.key?.name === '__name' && prop.value?.value === 'LoginView'
      )
  )
  if (!loginViewDecl) throw new Error('Cannot uniquely identify preserved LoginView')

  const exportSpecifiers = ast.program.body
    .filter((node) => node.type === 'ExportNamedDeclaration')
    .flatMap((node) => node.specifiers)
  const hLocal = exportSpecifiers.find((spec) => spec.exported?.name === 's')?.local?.name
  const refLocal = exportSpecifiers.find((spec) => spec.exported?.name === 'z')?.local?.name
  if (!hLocal || !refLocal) throw new Error('Cannot locate Vue h/ref helpers in entry bundle')

  const authApiName = authApiDecl.id.name
  const sessionStoreName = sessionStoreDecl.id.name
  const loginViewName = loginViewDecl.id.name

  const addition = `
${marker}
import { createAuthSetupView as __createAuthSetupView } from ${JSON.stringify(moduleUrl)};
let __authSetupRequired = false;
let __authProfiles = [];
const __origGetSession = ${authApiName}.getSession;
${authApiName}.getSession = async (...args) => {
  const response = await __origGetSession(...args);
  __authSetupRequired = Boolean(response?.data?.setup_required);
  if (Array.isArray(response?.data?.profiles)) __authProfiles = response.data.profiles;
  return response;
};
const __origLogin = ${authApiName}.login;
${authApiName}.login = async (...args) => {
  const response = await __origLogin(...args);
  if (Array.isArray(response?.data?.profiles)) __authProfiles = response.data.profiles;
  return response;
};
const __origLogout = ${authApiName}.logout;
${authApiName}.logout = async (...args) => {
  const response = await __origLogout(...args);
  __authSetupRequired = Boolean(response?.data?.setup_required);
  if (Array.isArray(response?.data?.profiles)) __authProfiles = response.data.profiles;
  return response;
};
${authApiName}.setup = (username, password, avatarColor) =>
  ${axiosName}.post('/auth/setup', { username, password, avatar_color: avatarColor });
${authApiName}.getProfiles = () => ${axiosName}.get('/auth/profiles');
${authApiName}.createProfile = (payload) => ${axiosName}.post('/auth/profiles', payload);
${authApiName}.updateProfile = (id, payload) =>
  ${axiosName}.patch(\`/auth/profiles/\${id}\`, payload);
${authApiName}.deleteProfile = (id) => ${axiosName}.delete(\`/auth/profiles/\${id}\`);
const __origLoginSetup = ${loginViewName}.setup;
${loginViewName}.setup = __createAuthSetupView({
  h: ${hLocal},
  ref: ${refLocal},
  useSessionStore: ${sessionStoreName},
  authApi: ${authApiName},
  logoUrl: '/brand-mark.png',
  isSetupRequired: () => __authSetupRequired,
  markSetupComplete: () => {
    __authSetupRequired = false;
  },
  getProfilesState: () => __authProfiles,
  setProfilesState: (list) => {
    __authProfiles = Array.isArray(list) ? list : [];
  },
  originalSetup: __origLoginSetup,
});
export { ${authApiName} as __nyxiaAuthApi, ${sessionStoreName} as __nyxiaSessionStore };
`
  const result = `${code}\n${addition}`
  parse(result, { sourceType: 'module' })
  return result
}

export function patchAccountSettings(code, { parse, moduleUrl }) {
  const marker = '/*nassav-account-settings-addon*/'
  if (code.includes(marker)) return code

  const ast = parse(code, { sourceType: 'module' })
  const entry = ast.program.body.find(
    (node) => node.type === 'ImportDeclaration' && /\/index-/.test(node.source.value)
  )
  const component = ast.program.body
    .flatMap((node) => node.declarations || [])
    .find(
      (node) =>
        node.init?.type === 'ObjectExpression' &&
        node.init.properties.some(
          (prop) => prop.key?.name === '__name' && prop.value?.value === 'GeneralSettingsPanel'
        )
    )
  if (!component || !entry) throw new Error('Cannot uniquely identify GeneralSettingsPanel')

  const name = component.id.name
  const addition = `
${marker}
import * as __accountRuntime from ${JSON.stringify(entry.source.value)};
import { createAccountSettingsPanel as __createAccountSettingsPanel } from ${JSON.stringify(moduleUrl)};
const __accountSettingsPanel = __createAccountSettingsPanel({
  h: __accountRuntime.s,
  ref: __accountRuntime.z,
  onMounted: __accountRuntime.m,
  authApi: __accountRuntime.__nyxiaAuthApi,
  useSessionStore: __accountRuntime.__nyxiaSessionStore,
  useToast: __accountRuntime.G,
});
const __origGeneralSetup = ${name}.setup;
${name}.setup = (props, context) => {
  const render = __origGeneralSetup(props, context);
  return (...args) => {
    const panel = render(...args);
    if (Array.isArray(panel?.children)) {
      panel.children = [...panel.children, __accountRuntime.s(__accountSettingsPanel)];
      panel.dynamicChildren = null;
    }
    return panel;
  };
};
`
  const result = `${code}\n${addition}`
  parse(result, { sourceType: 'module' })
  return result
}
