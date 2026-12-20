// Thin wrappers around Tauri so views stay readable.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog';

export const call = (cmd, args) => invoke(cmd, args);
export const on = (event, fn) => listen(event, (e) => fn(e.payload));
export const pickFile = (filters) => openDialog({ multiple: false, directory: false, filters });
export const pickSave = (defaultPath, filters) => saveDialog({ defaultPath, filters });

// Loader ids used by the backend <-> names shown in the UI
export const LOADER_NAME = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', neoforge: 'NeoForge', forge: 'Forge' };
export const loaderName = (l) => LOADER_NAME[l] || l;

export const errText = (e) => (typeof e === 'string' ? e : e?.message || JSON.stringify(e));

export function timeAgo(ms) {
  if (!ms) return 'Never';
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hour${s < 7200 ? '' : 's'} ago`;
  if (s < 172800) return 'Yesterday';
  if (s < 604800) return `${Math.floor(s / 86400)} days ago`;
  return new Date(ms).toLocaleDateString();
}

export function fmtPlaytime(sec) {
  if (!sec) return '0m';
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}

export const fmtNum = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n));
export const fmtClock = (ms) => (ms ? new Date(ms).toTimeString().slice(0, 8) : '');
export const recRam = (mods) => (mods < 50 ? [3, 5] : mods < 150 ? [6, 8] : mods < 300 ? [8, 10] : [10, 12]);
