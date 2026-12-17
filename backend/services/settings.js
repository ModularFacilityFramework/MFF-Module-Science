// Science's own settings, set on its Setup tab (table science_settings).
// The data folder: the one saved there, else MODULE_SCIENCE_DATA_BASE_DIR from
// core's .env. It only shapes the stored path of projects made from then on;
// Science creates, moves and deletes nothing in it.
const fs = require('fs');
const path = require('path');
const { HttpError, cleanString } = require('./http');

const DATA_FOLDER = 'data_base_dir';

async function savedValue(conn, name) {
  const rows = await conn.query('SELECT value FROM science_settings WHERE name = ?', [name]);
  return (rows && rows[0] && rows[0].value) || '';
}

// { folder, source: 'setup' | 'env' | 'none' }
async function dataFolder(conn, coreApi) {
  const saved = await savedValue(conn, DATA_FOLDER);
  if (saved) return { folder: saved, source: 'setup' };
  const env = (coreApi.getModuleConfig() || {}).DATA_BASE_DIR || '';
  return { folder: env, source: env ? 'env' : 'none' };
}

// An empty value removes the saved one, so the .env value counts again.
async function saveDataFolder(conn, value, userId) {
  const text = cleanString(value, { max: 900, field: 'The folder' });
  if (!text) {
    await conn.query('DELETE FROM science_settings WHERE name = ?', [DATA_FOLDER]);
    return;
  }
  if (!path.isAbsolute(text)) throw new HttpError(400, 'Give the full path of the folder, starting with /');
  const folder = path.resolve(text);
  const stat = await fs.promises.stat(folder).catch(() => null);
  if (!stat || !stat.isDirectory()) throw new HttpError(400, 'That folder does not exist on the server, or MFF cannot see it');
  await conn.query(
    `INSERT INTO science_settings (name, value, updated_by) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by)`,
    [DATA_FOLDER, folder, userId]
  );
}

module.exports = { dataFolder, saveDataFolder };
