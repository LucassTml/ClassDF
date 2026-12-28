import { signal } from '@preact/signals'
import { host } from './engine.js'
import { docs, settings, setSettings, working, ask, toast, fail } from './state.js'
import { close, openPaths } from './actions.js'

export const update = signal(null) // the newer version, once one is known
export async function checkUpdate({ quiet } = {}) {
  try { const u = await (quiet ? host.call('updateCheck') : working('Checking for updates', () => host.call('updateCheck'))); setSettings({ updateAt: Date.now() }); update.value = u; if (quiet) return; if (u) return startUpdate(); toast('You have the latest version') } catch (e) { if (!quiet) fail(e); else console.warn('update check', e.message) }
}
export async function startUpdate() {
  const u = update.value; if (!u) return checkUpdate(); if (await ask({ kind: 'update', title: `ClassDF ${u.version} is available`, update: u }) !== true) return
  if (u.how === 'manual' || u.how === 'source') return host.call('external', u.page)
  try {
    await working('Downloading the update', async p => { const off = host.on('update-progress', p); try { await host.call('updateGet') } finally { off() } })
    const open = docs.value.map(d => d.path.value).filter(Boolean); for (const d of [...docs.value]) if (!await close(d)) return toast('The update is downloaded. Press Update again when you are ready.')
    setSettings({ reopen: open }); const r = await working(u.how === 'pacman' ? 'Installing. Enter your password if asked' : 'Installing the update', () => host.call('updateInstall'))
    if (r?.command) { setSettings({ reopen: [] }); await openPaths(open); if (await ask({ kind: 'confirm', title: 'Finish in a terminal', text: `Your system did not offer a password window. Run this, then start ClassDF again:\n\n${r.command}`, ok: 'Copy command' }) === true) { await host.call('copyText', r.command); toast('Copied') } }
  } catch (e) { setSettings({ reopen: [] }); fail(e) }
}
export async function afterStart() { // reopen what was open before an update, then look for a new one at most once a day
  const l = settings.value.reopen || []; if (l.length) { setSettings({ reopen: [] }); await openPaths(l) }
  if (settings.value.autoUpdate !== false && Date.now() - (settings.value.updateAt || 0) > 20 * 3600e3) setTimeout(() => checkUpdate({ quiet: true }), 4000)
}
