import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalize } from "./sim.js";

export const SAVE_NAME = "players.json";

export async function createStore(dataDir) {
  await mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, SAVE_NAME);
  let data = { players: {}, chat: [] };
  try {
    const raw = await readFile(file, "utf8");
    const parsed = JSON.parse(raw);
    data = {
      players: parsed.players && typeof parsed.players === "object" ? parsed.players : {},
      chat: Array.isArray(parsed.chat) ? parsed.chat.slice(-40) : [],
    };
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  for (const player of Object.values(data.players)) normalize(player);

  let writing = Promise.resolve();
  let timer = null;

  function serializable() {
    const players = {};
    for (const [key, player] of Object.entries(data.players)) {
      const { _dirty, _chatAt, ...rest } = player;
      players[key] = rest;
    }
    return { players, chat: data.chat.slice(-40) };
  }

  function flush() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const snapshot = JSON.stringify(serializable());
    writing = writing
      .then(async () => {
        const tmp = `${file}.${process.pid}.tmp`;
        await writeFile(tmp, snapshot);
        await rename(tmp, file);
      })
      .catch((error) => {
        console.error("Failed to save Acornvale data:", error.message);
      });
    return writing;
  }

  function markDirty() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, 2000);
    timer.unref?.();
  }

  return {
    file,
    get(key) {
      return data.players[key] || null;
    },
    upsert(player) {
      data.players[player.nameKey] = player;
    },
    all() {
      return Object.values(data.players);
    },
    count() {
      return Object.keys(data.players).length;
    },
    chat() {
      return data.chat.slice(-40);
    },
    addChat(message) {
      data.chat.push(message);
      if (data.chat.length > 40) data.chat.splice(0, data.chat.length - 40);
      markDirty();
    },
    markDirty,
    flush,
  };
}
