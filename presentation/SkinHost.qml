pragma ComponentBehavior: Bound

import QtQuick
import Quickshell
import Quickshell.Io
import "common/skinmanifest.mjs" as SM

// Picks the active skin and says why. For `requested` (appearance.skin) and then along the
// fallback chain (skinmanifest.mjs resolveChain), a skin is usable only if:
//   its skins/<name>/skin.json is found and valid (and layout.json, if it has one),
//   every module in requires.qmlModules imports (a throwaway object importing it is created:
//     a missing module, or one whose plugin can't load, throws; see API notes),
//   every QML file it declares compiles (Qt.createComponent; nothing is instantiated),
//   and its data object, if it declares one, comes up with ok (plain: its token files).
// Each step is logged and kept in `chain`; `notices` feeds the config contract. The chain is
// worked out once when `enabled` turns on (the config has been read) and again when
// `requested` changes. Skins are searched in the shipped skins/ and then in the directories
// of SHELLF_SKIN_DIRS (colon-separated; the tests' skins).
// Knows no skin: everything skin-specific comes from the manifest and the skin's files.
Scope {
    id: root
    required property string requested
    required property string scheme
    property bool enabled: false
    property bool locked: false
    property bool pendingResolve: false

    readonly property var searchDirs: [decodeURIComponent(Qt.resolvedUrl("../skins/").toString().replace(/^file:\/\//, ""))]
        .concat((Quickshell.env("SHELLF_SKIN_DIRS") ?? "").split(":").filter(d => d !== "").map(d => d.endsWith("/") ? d : d + "/"))

    property bool resolved: false
    property string active: "debug"        // a skin name, or "debug" when the chain ended there
    property var chain: []                  // [{ skin, ok, reason }]
    property var notices: []                // strings, for the config contract
    property var warnings: []               // the active manifest's (switcher)
    property var manifest: null             // the active skin's, validated (skinmanifest.mjs)
    property var layout: SM.DEFAULT_LAYOUT
    property string qmlDir: ""              // file URL of the active skin's QML, trailing /
    property string externalThemePath: ""   // active skin's external-theme JSON path, or ""
    property var skinData: null             // the active skin's data object (plain: Skin.qml)
    // The lock view's skin: the active one if it provides lock, else plain (if usable).
    property var lockSkin: null             // { name, url, data } or null (debug)
    // The four windows' views (Stage 10d), per window (SM.WINDOWS):
    //   { skin, url, data, reason, plain }: the active skin's file if it provides the window and the
    //   file compiles, else plain's (reason says why), else skin "debug" with url "".
    // A window file that fails to compile costs only that window, not the skin (probe skips
    // them); the host falls back further at run time if loading still fails (SurfaceView).
    property var windows: ({})

    // Usable right now: a skin is active and its data (if any) still says ok. Plain's token
    // files are watched; if they break while running, every view goes debug, as before.
    readonly property bool ok: active !== "debug" && (skinData === null || skinData.ok !== false)
    readonly property string error: skinData && skinData.error !== undefined ? skinData.error : ""

    function provides(surface) { return ok && manifest !== null && manifest.provides.includes(surface); }
    function fileUrl(key) {
        const f = manifest && manifest.files[key];
        return f ? qmlDir + f : "";
    }
    // The skin's view of one component: its own file (files.items) or the generic one.
    function itemUrl(name) {
        const own = manifest && manifest.files.items[name];
        return own ? qmlDir + own : fileUrl("item");
    }
    function ownItem(name) { return !!(manifest && manifest.files.items[name]); }

    Component {
        id: fileComp
        FileView { blockLoading: true; printErrors: false }
    }
    // Reads a file synchronously; "" when it's missing or empty.
    function read(path) {
        const f = fileComp.createObject(root, { path }) as FileView;
        const t = f.text();
        f.destroy();
        return t;
    }
    // A QML module is importable if an object importing it can be created. The name is
    // validated by skinmanifest.mjs first, so nothing else reaches the generated source.
    function hasModule(m) {
        try {
            const o = Qt.createQmlObject(`import ${m}\nimport QtQml\nQtObject {}`, root, `skin-module-probe:${m}`);
            o.destroy();
            return "";
        } catch (e) {
            return e.qmlErrors && e.qmlErrors.length > 0 ? e.qmlErrors[0].message : String(e);
        }
    }
    property var compileCache: ({})
    function compileError(url) {
        if (Object.prototype.hasOwnProperty.call(compileCache, url)) return compileCache[url];
        const c = Qt.createComponent(url, Component.PreferSynchronous);
        const err = c.status === Component.Ready ? ""
            : c.status === Component.Error ? c.errorString().trim().split("\n")[0] : "did not load synchronously";
        c.destroy();
        compileCache[url] = err;
        return err;
    }

    // One skin, all checks. Returns { ok, reason, fallback, manifest, layout, qmlDir, data }.
    // A data object is created only for a skin that passed everything else, and kept only
    // if that skin becomes active (or is plain, for the lock); otherwise destroyed.
    property var probed: ({})
    function probe(name) {
        if (probed[name]) return probed[name];
        const r = probeUncached(name);
        const p = Object.assign({}, probed);
        p[name] = r;
        probed = p;
        return r;
    }
    function probeUncached(name) {
        let rawText = "";
        const dir = searchDirs.find(d => {
            const t = root.read(`${d}${name}/skin.json`);
            if (t !== "") { rawText = t; return true; }
            return false;
        });
        if (dir === undefined) return { ok: false, reason: `no skin named "${name}" (searched ${searchDirs.join(", ")})` };
        let raw;
        try { raw = JSON.parse(rawText); } catch (e) { return { ok: false, reason: `skin.json: ${e.message}` }; }
        const fallback = raw && typeof raw.fallback === "string" ? raw.fallback : "";
        const v = SM.validateManifest(raw, name);
        if (!v.ok) return { ok: false, fallback, reason: `skin.json: ${v.errors.slice(0, 3).join("; ")}` };
        const m = v.manifest;
        let layout = SM.DEFAULT_LAYOUT;
        const lt = read(`${dir}${name}/layout.json`);
        if (lt !== "") {
            let lraw;
            try { lraw = JSON.parse(lt); } catch (e) { return { ok: false, fallback, reason: `layout.json: ${e.message}` }; }
            const lv = SM.validateLayout(lraw);
            if (!lv.ok) return { ok: false, fallback, reason: `layout.json: ${lv.errors.slice(0, 3).join("; ")}` };
            layout = lv.layout;
        }
        for (const mod of m.modules) {
            const why = hasModule(mod);
            if (why !== "") return { ok: false, fallback, reason: `QML module ${mod} unavailable: ${why}` };
        }
        const rawQmlPath = `${dir}${name}/${m.qml === "." ? "" : m.qml + "/"}`;
        const qmlDir = `file://${rawQmlPath.replace(/%/g, "%25").replace(/#/g, "%23").replace(/\?/g, "%3F")}`;
        const files = Array.from(new Set(Object.entries(m.files).filter(([k]) => k !== "items" && k !== "shadow" && k !== "externalTheme" && !SM.WINDOWS.includes(k)).map(([, f]) => f).concat(Object.values(m.files.items))));
        for (const f of files) {
            const why = compileError(qmlDir + f);
            if (why !== "") return { ok: false, fallback, reason: `${f} fails to load: ${why}` };
        }
        let data = null;
        if (m.files.data) {
            const dc = Qt.createComponent(qmlDir + m.files.data);
            data = dc.createObject(root, { scheme: root.scheme });
            dc.destroy();
            if (!data) return { ok: false, fallback, reason: `${m.files.data}: could not be created` };
            if (data["ok"] === false) {
                const why = data["error"] || "its data is unusable";
                data.destroy();
                return { ok: false, fallback, reason: why };
            }
        }
        const externalThemePath = m.files.externalTheme ? `${dir}${name}/${m.files.externalTheme}` : "";
        return { ok: true, reason: "", fallback, manifest: m, layout, qmlDir, externalThemePath, data, warnings: v.warnings };
    }

    function getPlain() { return probe("plain"); }
    function plainWindowFor(win) {
        const pl = getPlain();
        return pl.ok && pl.manifest.provides.includes(win) ? { url: pl.qmlDir + pl.manifest.files[win], data: pl.data } : null;
    }

    // One window's view: the active skin's, else plain's, else debug (see `windows`).
    function windowView(win, a, activeName) {
        let reason = "";
        if (a && a.manifest.provides.includes(win)) {
            const url = a.qmlDir + a.manifest.files[win];
            const why = compileError(url);
            if (why === "") return { skin: activeName, url, data: a.data, reason, plain: null, getPlain: () => root.plainWindowFor(win) };
            reason = `skin "${activeName}": ${a.manifest.files[win]} fails to load: ${why}; using plain`;
            console.warn(`shellf skin: ${reason}`);
        }
        const pl = getPlain();
        if (pl.ok && pl.manifest.provides.includes(win)) {
            const url = pl.qmlDir + pl.manifest.files[win];
            const why = compileError(url);
            if (why === "") return { skin: "plain", url, data: pl.data, reason, plain: null };
            reason = (reason ? reason + "; " : "") + `plain: ${pl.manifest.files[win]} fails to load: ${why}`;
        }
        return { skin: "debug", url: "", data: null, reason, plain: null };
    }

    function resolve() {
        // A switch at runtime (Stage 10e: brut ↔ plain on a config change). The views read
        // manifest, qmlDir and skinData; they must never see a mix of two skins, nor a data
        // object that is gone. So: no manifest first (every file URL "", the views unload),
        // then the old data objects go, then the new directory, layout and data, and the
        // manifest last.
        manifest = null;
        skinData = null;
        lockSkin = null;
        windows = ({});
        compileCache = ({});
        for (const p of Object.values(probed)) if (p.data) { p.data.destroy(); p.data = null; }
        probed = ({});
        const c = SM.resolveChain(requested, probe);
        for (const s of c.steps) {
            if (s.ok) console.info(`shellf skin: ${s.skin}: usable`);
            else console.warn(`shellf skin: ${s.skin}: ${s.reason}`);
        }
        const a = c.active === "debug" ? null : probed[c.active];
        qmlDir = a ? a.qmlDir : "";
        externalThemePath = a ? a.externalThemePath : "";
        layout = a ? a.layout : SM.DEFAULT_LAYOUT;
        skinData = a ? a.data : null;
        manifest = a ? a.manifest : null;   // last: see the top of resolve()
        warnings = a ? a.warnings : [];
        for (const w of warnings) console.warn(`shellf skin: ${c.active}: ${w}`);
        const lk = a && a.manifest.provides.includes("lock") ? a : getPlain();
        lockSkin = lk.ok && lk.manifest.provides.includes("lock") ? { name: lk.manifest.name, url: lk.qmlDir + lk.manifest.files.lock, data: lk.data, options: lk.manifest.options } : null;
        const w = {};
        for (const win of SM.WINDOWS) w[win] = windowView(win, a, c.active);
        windows = w;
        const pl = probed["plain"] ?? null;
        // Data objects of skins that aren't in use are let go.
        for (const p of Object.values(probed)) if (p.data && p !== a && p !== lk && p !== pl) { p.data.destroy(); p.data = null; }
        chain = c.steps;
        notices = SM.chainNotices(c).concat(warnings.map(w => `skin "${c.active}": ${w}`));
        active = c.active;
        resolved = true;
        console.info(`shellf skin: active ${active}`);
    }

    function scheduleResolve() {
        if (!enabled) return;
        if (locked && resolved) { pendingResolve = true; return; }
        pendingResolve = false;
        resolve();
    }
    onEnabledChanged: scheduleResolve()
    onRequestedChanged: scheduleResolve()
    onLockedChanged: if (!locked && pendingResolve) scheduleResolve()
    onSchemeChanged: {
        if (!enabled) return;
        if (skinData && skinData.scheme !== undefined) skinData.scheme = scheme;
        const extra = [lockSkin ? lockSkin.data : null];
        for (const p of Object.values(probed)) if (p && p.data) extra.push(p.data);
        for (const v of Object.values(windows)) {
            extra.push(v.data);
            if (v.plain) extra.push(v.plain.data);
        }
        for (const d of extra)
            if (d && d !== skinData && d.scheme !== undefined && d.scheme !== scheme) d.scheme = scheme;
    }
    Component.onCompleted: if (enabled && !resolved) scheduleResolve()

    function snapshot() {
        return {
            requested, active, ok, error, chain, notices,
            provides: manifest ? manifest.provides : [], lock: lockSkin ? lockSkin.name : "debug",
            windows: Object.keys(windows).reduce((m, k) => { m[k] = { skin: windows[k].skin, reason: windows[k].reason }; return m; }, {}),
            layout: layout.groups.map(g => `${g.name}: ${g.components.join(",")}`),
        };
    }
}
