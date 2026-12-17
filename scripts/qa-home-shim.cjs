// Loaded with NODE_OPTIONS=--require. Electron's app.getPath('home') ignores USERPROFILE on Windows;
// point it at the sandbox so main-process code that uses it cannot reach the real home.
// 'electron' is not resolvable yet at preload time, so patch it on its first require.
const Module = require('module')
const home = process.env.QA_SANDBOX_HOME
const load = Module._load
if (home) {
  Module._load = function (request, ...rest) {
    const mod = load.call(this, request, ...rest)
    if (request === 'electron' && mod && mod.app && !mod.app.__qaHome) {
      const orig = mod.app.getPath.bind(mod.app)
      mod.app.getPath = (name) => (name === 'home' ? home : orig(name))
      mod.app.__qaHome = true
    }
    return mod
  }
}
