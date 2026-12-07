const SCHEME = "komodo-tracker";
const HOST = "pair";

export function encodePairingCode(gistId, token) {
  const g = encodeURIComponent(String(gistId || "").trim());
  const t = encodeURIComponent(String(token || "").trim());
  return `${SCHEME}://${HOST}?v=1&gist=${g}&token=${t}`;
}

export function decodePairingCode(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return null;
  const prefix = `${SCHEME}://${HOST}`;
  if (!trimmed.toLowerCase().startsWith(prefix)) return null;
  const qIndex = trimmed.indexOf("?");
  if (qIndex === -1) return null;
  const query = trimmed.slice(qIndex + 1);
  const params = {};
  for (const part of query.split("&")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const k = decodeURIComponent(part.slice(0, eq).replace(/\+/g, " "));
    const v = decodeURIComponent(part.slice(eq + 1).replace(/\+/g, " "));
    params[k] = v;
  }
  const gistId = (params.gist || "").trim();
  const token = (params.token || "").trim();
  if (!gistId || !token) return null;
  return { gistId, token };
}

function mergeListByTimestamp(localItems, remoteItems) {
  const byId = new Map();
  for (const item of localItems || []) {
    byId.set(item.id, { ...item, isDeleted: Boolean(item.isDeleted) });
  }
  for (const rawRemote of remoteItems || []) {
    const remoteItem = { ...rawRemote, isDeleted: Boolean(rawRemote.isDeleted) };
    const current = byId.get(remoteItem.id);
    const takeRemote =
      !current ||
      remoteItem.updatedAt > current.updatedAt ||
      (remoteItem.updatedAt === current.updatedAt && remoteItem.isDeleted && !current.isDeleted);
    if (takeRemote) {
      byId.set(remoteItem.id, remoteItem);
    }
  }
  return Array.from(byId.values()).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

/**
 * Identisch zu TaskMergeEngine.kt auf Android:
 * Ermöglicht gemeinsames Arbeiten auf Android + Geschäfts-iPhone unter derselben userId.
 */
export function mergeUserPayloads(local, remote) {
  if (!remote) {
    return {
      schemaVersion: 3,
      user: local.user,
      tasks: [...(local.tasks || [])],
      milkEntries: [...(local.milkEntries || [])]
    };
  }

  const mergedUser =
    (remote.user?.updatedAt || 0) > (local.user?.updatedAt || 0)
      ? remote.user
      : local.user;

  return {
    schemaVersion: 3,
    user: mergedUser,
    tasks: mergeListByTimestamp(local.tasks, remote.tasks),
    milkEntries: mergeListByTimestamp(local.milkEntries, remote.milkEntries)
  };
}

export function payloadsEqual(a, b) {
  if (!a || !b) return false;
  if (a.user?.id !== b.user?.id || a.user?.name !== b.user?.name || a.user?.updatedAt !== b.user?.updatedAt) {
    return false;
  }
  const tasksA = a.tasks || [];
  const tasksB = b.tasks || [];
  if (tasksA.length !== tasksB.length) return false;
  for (let i = 0; i < tasksA.length; i++) {
    const t1 = tasksA[i];
    const t2 = tasksB[i];
    if (
      t1.id !== t2.id ||
      t1.name !== t2.name ||
      t1.durationValue !== t2.durationValue ||
      t1.durationUnit !== t2.durationUnit ||
      t1.occurrences !== t2.occurrences ||
      t1.frequency !== t2.frequency ||
      t1.updatedAt !== t2.updatedAt ||
      Boolean(t1.isDeleted) !== Boolean(t2.isDeleted)
    ) {
      return false;
    }
  }

  const milkA = a.milkEntries || [];
  const milkB = b.milkEntries || [];
  if (milkA.length !== milkB.length) return false;
  for (let i = 0; i < milkA.length; i++) {
    const m1 = milkA[i];
    const m2 = milkB[i];
    if (
      m1.id !== m2.id ||
      m1.dateIso !== m2.dateIso ||
      m1.timeMinutes !== m2.timeMinutes ||
      m1.amountMl !== m2.amountMl ||
      m1.updatedAt !== m2.updatedAt ||
      Boolean(m1.isDeleted) !== Boolean(m2.isDeleted)
    ) {
      return false;
    }
  }

  return true;
}

export const SHARED_PIZZA_FILE_NAME = "shared_pizza.json";

export function mergeSharedPizzaPayloads(local, remote) {
  const localBets = local?.pizzaBets || [];
  if (!remote) {
    return {
      schemaVersion: 1,
      pizzaBets: [...localBets].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    };
  }
  return {
    schemaVersion: 1,
    pizzaBets: mergeListByTimestamp(localBets, remote.pizzaBets)
  };
}

export function sharedPizzaPayloadsEqual(a, b) {
  if (!a || !b) return false;
  const listA = a.pizzaBets || [];
  const listB = b.pizzaBets || [];
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i++) {
    const p1 = listA[i];
    const p2 = listB[i];
    if (
      p1.id !== p2.id ||
      p1.title !== p2.title ||
      (p1.description || "") !== (p2.description || "") ||
      p1.dateIso !== p2.dateIso ||
      (p1.winnerUserId || null) !== (p2.winnerUserId || null) ||
      Boolean(p1.isPaid) !== Boolean(p2.isPaid) ||
      (p1.createdByUserId || "") !== (p2.createdByUserId || "") ||
      p1.updatedAt !== p2.updatedAt ||
      Boolean(p1.isDeleted) !== Boolean(p2.isDeleted)
    ) {
      return false;
    }
  }
  return true;
}

const USER_FILE_REGEX = /^user_.*\.json$/;

function baseHeaders(token, extra = {}) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${String(token).trim()}`,
    ...extra
  };
}

function mapHttpError(status) {
  if (status === 401) return "GitHub-Token ungültig oder abgelaufen (401).";
  if (status === 403) return "Keine Berechtigung für Gists (403). Bitte 'Gists: Read and write' prüfen.";
  if (status === 404) return "Sync-Gist nicht gefunden oder Token fehlt der Zugriff (404).";
  return `GitHub-Fehler (${status}). Bitte später erneut versuchen.`;
}

export const GitHubGistApi = {
  async createPrivateGistFiles(token, filesMap) {
    const files = {};
    for (const [name, content] of Object.entries(filesMap || {})) {
      files[name] = { content };
    }
    const res = await fetch("https://api.github.com/gists", {
      method: "POST",
      cache: "no-store",
      headers: baseHeaders(token, { "Content-Type": "application/json" }),
      body: JSON.stringify({
        description: "Komodo Tracker Sync (privat)",
        public: false,
        files
      })
    });
    if (!res.ok) throw new Error(mapHttpError(res.status));
    const data = await res.json();
    return data.id;
  },

  async createPrivateGist(token, fileName, content) {
    return this.createPrivateGistFiles(token, { [fileName]: content });
  },

  async pushFiles(token, gistId, filesMap) {
    const entries = Object.entries(filesMap || {});
    if (entries.length === 0) return;
    const files = {};
    for (const [name, content] of entries) {
      files[name] = { content };
    }
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId.trim())}`, {
      method: "PATCH",
      cache: "no-store",
      headers: baseHeaders(token, { "Content-Type": "application/json" }),
      body: JSON.stringify({ files })
    });
    if (!res.ok) throw new Error(mapHttpError(res.status));
  },

  async pushUserFile(token, gistId, fileName, content) {
    return this.pushFiles(token, gistId, { [fileName]: content });
  },

  async fetchAllSyncFiles(token, gistId) {
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId.trim())}`, {
      method: "GET",
      cache: "no-store",
      headers: baseHeaders(token)
    });
    if (!res.ok) throw new Error(mapHttpError(res.status));
    const gist = await res.json();
    const userFiles = {};
    let sharedPizzaJson = null;

    for (const [name, fileObj] of Object.entries(gist.files || {})) {
      const isUserFile = USER_FILE_REGEX.test(name);
      const isPizzaFile = name === SHARED_PIZZA_FILE_NAME;
      if (!isUserFile && !isPizzaFile) continue;

      let content;
      if (fileObj.truncated && fileObj.raw_url) {
        const rawRes = await fetch(fileObj.raw_url, {
          method: "GET",
          cache: "no-store",
          headers: baseHeaders(token)
        });
        if (!rawRes.ok) throw new Error(mapHttpError(rawRes.status));
        content = await rawRes.text();
      } else {
        content = fileObj.content || "";
      }

      if (isUserFile) {
        userFiles[name] = content;
      } else if (isPizzaFile) {
        sharedPizzaJson = content;
      }
    }
    return { userFiles, sharedPizzaJson };
  },

  async fetchAllUserFiles(token, gistId) {
    const { userFiles } = await this.fetchAllSyncFiles(token, gistId);
    return userFiles;
  }
};
