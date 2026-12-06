// Pure state machine for ThemeModel.qml (startup ordering between stateDir/theme.json,
// skin tokens load, config defaultScheme changes, user toggles, and resyncs). No Qt.*,
// no object spread (Qt 6.12 .mjs compatible).

export function validScheme(s) {
  return s === "dark" || s === "light" ? s : "";
}

export function initialState(defaultScheme, hasStateDir, hasPath) {
  const def = defaultScheme || "dark";
  return {
    scheme: def,
    defaultScheme: def,
    savedScheme: "",
    savedRead: !hasStateDir,
    enabled: false,
    tokensReady: !hasPath,
    startupSynced: false,
    userToggled: false,
    pendingResync: false,
    hasPath: !!hasPath,
  };
}

function tryStartup(st, dryRun) {
  if (!st.enabled || !st.tokensReady || !st.savedRead || st.startupSynced) {
    return { state: st, persist: "", submit: null, reloadTokens: false };
  }
  const scheme = st.userToggled ? st.scheme : (st.savedScheme !== "" ? st.savedScheme : st.defaultScheme);
  const regen = st.pendingResync || st.hasPath;
  const next = Object.assign({}, st, {
    startupSynced: true,
    pendingResync: false,
    scheme,
  });
  const ext = validScheme(scheme);
  return {
    state: next,
    persist: "",
    submit: !dryRun && ext ? { scheme: ext, regen } : null,
    reloadTokens: false,
  };
}

export function reduce(st, ev, dryRun) {
  switch (ev.type) {
    case "boot": {
      const saved = validScheme(ev.savedScheme);
      const next = Object.assign({}, st, {
        savedScheme: saved || st.savedScheme,
        scheme: saved && !st.userToggled ? saved : st.scheme,
        savedRead: ev.hasStateDir ? true : st.savedRead,
      });
      return tryStartup(next, dryRun);
    }
    case "savedLoaded": {
      const saved = validScheme(ev.savedScheme);
      const next = Object.assign({}, st, {
        savedScheme: saved,
        savedRead: true,
      });
      return tryStartup(next, dryRun);
    }
    case "enabled": {
      const next = Object.assign({}, st, { enabled: !!ev.value });
      return tryStartup(next, dryRun);
    }
    case "externalPathChanged": {
      const hasPath = !!ev.hasPath;
      const next = Object.assign({}, st, {
        hasPath,
        tokensReady: !hasPath,
        pendingResync: st.startupSynced && hasPath ? true : st.pendingResync,
      });
      if (!hasPath) return tryStartup(next, dryRun);
      return { state: next, persist: "", submit: null, reloadTokens: false };
    }
    case "tokensFinished": {
      const next = Object.assign({}, st, { tokensReady: true });
      if (!next.startupSynced) return tryStartup(next, dryRun);
      if (!next.pendingResync) return { state: next, persist: "", submit: null, reloadTokens: false };
      const flushed = Object.assign({}, next, { pendingResync: false });
      const ext = validScheme(flushed.scheme);
      return {
        state: flushed,
        persist: "",
        submit: flushed.enabled && !dryRun && ext ? { scheme: ext, regen: true } : null,
        reloadTokens: false,
      };
    }
    case "defaultSchemeChanged": {
      const def = ev.scheme || "dark";
      if (!st.startupSynced) {
        const next = Object.assign({}, st, {
          defaultScheme: def,
          scheme: st.savedScheme === "" && !st.userToggled ? def : st.scheme,
        });
        return { state: next, persist: "", submit: null, reloadTokens: false };
      }
      const next = Object.assign({}, st, { defaultScheme: def, scheme: def });
      const ext = validScheme(def);
      const canAct = next.enabled && !dryRun && ext !== "";
      return {
        state: next,
        persist: canAct ? ext : "",
        submit: canAct ? { scheme: ext, regen: true } : null,
        reloadTokens: false,
      };
    }
    case "userApply": {
      const next = Object.assign({}, st, { userToggled: true, scheme: ev.scheme });
      const ext = validScheme(ev.scheme);
      const canAct = next.enabled && !dryRun && ext !== "";
      return {
        state: next,
        persist: canAct ? ext : "",
        submit: canAct ? { scheme: ext, regen: false } : null,
        reloadTokens: false,
      };
    }
    case "resync": {
      if (!st.enabled || !st.startupSynced) {
        const next = Object.assign({}, st, { pendingResync: true });
        return { state: next, persist: "", submit: null, reloadTokens: st.hasPath };
      }
      if (!st.hasPath) {
        const ext = validScheme(st.scheme);
        return {
          state: st,
          persist: "",
          submit: !dryRun && ext ? { scheme: ext, regen: false } : null,
          reloadTokens: false,
        };
      }
      const next = Object.assign({}, st, { pendingResync: true });
      return { state: next, persist: "", submit: null, reloadTokens: true };
    }
    default:
      return { state: st, persist: "", submit: null, reloadTokens: false };
  }
}
