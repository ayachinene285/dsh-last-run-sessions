/**
 * dsh-last-run-sessions（客户端侧）
 *
 * 在侧栏「任务 / 频道 / 本次启动」这一排页签后面再加一个「上次启动」：
 * 列出上一个 DSH 进程里、「本次启动」中还留着（没被右键移除）的会话，
 * 用来快速回忆起昨天/上次开机时在做什么。
 *
 * 原理：本插件在运行期间不停把「本次启动」那一份列表（已排除被移除的）
 * 快照到 localStorage；进程一换，旧快照就变成「上次启动」。
 * 它只读取官方 sessions / workspaces 仓库，不改任何会话数据。
 *
 * @module dsh-last-run-sessions/client
 */

window.__ModuleLoader__.load({
  id: "dsh-last-run-sessions",
  factory: (require) => {
    const React = require("react");
    const module = { exports: {} };
    const exports = module.exports;

    const inject = ["slots", "sessions", "workspaces", "locale"];

    const TAB_ID = "dsh-last-run-sessions";
    const STATE_URL = "/api/dsh-last-run-sessions/state";
    const STORE_KEY = "dsh-last-run-sessions.state.v1";
    /** 只读：dsh-run-sessions 把「本次启动」里被移除的会话记在这里。 */
    const RUN_LAYOUT_KEY = "dsh-run-sessions.layout.v1";
    const STYLE_ATTR = "data-dsh-last-run-sessions-style";
    const TAB_ORDER = 40;
    const WRITE_DEBOUNCE_MS = 600;
    const WRITE_INTERVAL_MS = 8000;

    const ZH_TEXTS = {
      zh: true,
      tab: "上次启动",
      heading: "上次启动",
      count: function (n) { return "共 " + n + " 个会话"; },
      loading: "正在读取上次启动…",
      empty: "上次启动里没有留下会话。",
      first: "还没有上一次的记录。下次重启 DSH 之后，这里会显示这次「本次启动」里留下的会话。",
      failed: "上次启动渲染失败",
      untitled: "未命名会话",
      open: "打开会话",
      remove: "从上次启动移除",
      removeHint: "只从这个列表里移除，不影响 DSH 里的会话",
      restore: "恢复",
      hiddenCount: function (n) { return "已移除 " + n + " 个"; },
      clear: "清除这条记录",
      savedAt: function (stamp) { return "上次启动：" + stamp; },
      just: "刚刚",
      minutes: function (n) { return n + " 分钟前"; },
      hours: function (n) { return n + " 小时前"; },
      days: function (n) { return n + " 天前"; },
      running: "正在运行",
    };

    const EN_TEXTS = {
      zh: false,
      tab: "Last run",
      heading: "Last run",
      count: function (n) { return n + (n === 1 ? " session" : " sessions"); },
      loading: "Reading the last run…",
      empty: "The last run left no sessions behind.",
      first: "Nothing recorded yet. After the next DSH restart this tab will show the sessions that were left in This run.",
      failed: "Could not render the last run",
      untitled: "Untitled session",
      open: "Open session",
      remove: "Remove from last run",
      removeHint: "Only removes it from this list, the session stays in DSH",
      restore: "Restore",
      hiddenCount: function (n) { return n + " removed"; },
      clear: "Forget this run",
      savedAt: function (stamp) { return "Last run: " + stamp; },
      just: "just now",
      minutes: function (n) { return n + " min ago"; },
      hours: function (n) { return n + " h ago"; },
      days: function (n) { return n + " d ago"; },
      running: "Running",
    };

    function textsFor(zh) {
      return zh ? ZH_TEXTS : EN_TEXTS;
    }

    function detectZh() {
      try {
        const lang = String((document.documentElement && document.documentElement.lang) || navigator.language || "");
        return lang.toLowerCase().indexOf("zh") === 0;
      } catch (_) {
        return true;
      }
    }

    function createTextStore(initial) {
      let state = initial;
      const listeners = new Set();
      return {
        getSnapshot: function () { return state; },
        subscribe: function (listener) {
          listeners.add(listener);
          return function () { listeners.delete(listener); };
        },
        set: function (next) {
          if (next === state) return;
          state = next;
          listeners.forEach(function (listener) {
            try { listener(); } catch (_) { /* 忽略单个订阅者 */ }
          });
        },
      };
    }

    const CSS = [
      ".dls-panel{position:relative;display:flex;flex-direction:column;flex:1 1 auto;min-height:0;height:100%;overflow:hidden}",
      ".dls-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:10px 12px 2px;flex:none}",
      ".dls-head-title{font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary,#9ca3af)}",
      ".dls-head-meta{font-size:11px;color:var(--dsw-alias-label-tertiary,#9ca3af);white-space:nowrap}",
      ".dls-sub{padding:0 12px 8px;font-size:11px;color:var(--dsw-alias-label-tertiary,#9ca3af);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:none}",
      ".dls-list{display:flex;flex-direction:column;gap:1px;padding:0 6px 12px;overflow-y:auto;min-height:0;flex:1 1 auto}",
      ".dls-row{display:flex;flex-direction:column;gap:2px;width:100%;min-width:0;padding:6px 8px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}",
      ".dls-row:hover{background:var(--dsw-alias-fill-secondary,rgba(127,127,127,.12))}",
      ".dls-row.is-current{background:var(--dsw-alias-fill-secondary,rgba(127,127,127,.16));box-shadow:inset 2px 0 0 var(--dsw-static-blue-500,#3b82f6)}",
      ".dls-title{display:flex;align-items:center;gap:6px;min-width:0;font-size:13px;line-height:1.35}",
      ".dls-title-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dls-dot{flex:none;width:6px;height:6px;border-radius:3px;background:var(--dsw-static-blue-500,#3b82f6)}",
      ".dls-meta{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-tertiary,#9ca3af);min-width:0}",
      ".dls-meta-ws{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:55%}",
      ".dls-meta-time{flex:none}",
      ".dls-empty{padding:18px 14px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#9ca3af)}",
      ".dls-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 12px 10px;flex:none;font-size:11px;color:var(--dsw-alias-label-tertiary,#9ca3af)}",
      ".dls-link{border:0;background:transparent;color:var(--dsw-static-blue-500,#3b82f6);font:inherit;font-size:11px;cursor:pointer;padding:0}",
      ".dls-menu{position:absolute;z-index:20;min-width:168px;padding:4px;border-radius:10px;background:var(--dsw-alias-bg-elevated,#1f2430);box-shadow:0 8px 24px rgba(0,0,0,.35);border:1px solid var(--dsw-alias-border-subtle,rgba(127,127,127,.24));display:flex;flex-direction:column;gap:2px}",
      ".dls-menu-item{border:0;background:transparent;color:inherit;font:inherit;font-size:12px;text-align:left;padding:6px 8px;border-radius:6px;cursor:pointer}",
      ".dls-menu-item:hover{background:var(--dsw-alias-fill-secondary,rgba(127,127,127,.14))}",
      ".dls-menu-item.is-danger{color:var(--dsw-alias-state-error-primary,#ef4444)}",
    ].join("");

    function ensureStyle() {
      try {
        if (document.querySelector("style[" + STYLE_ATTR + "]")) return;
        const style = document.createElement("style");
        style.setAttribute(STYLE_ATTR, "");
        style.dataset.plugin = "dsh-last-run-sessions";
        style.dataset.pluginCss = "dsh-last-run-sessions/styles";
        style.textContent = CSS;
        document.head.appendChild(style);
      } catch (_) {
        // 样式挂不上只影响观感。
      }
    }

    function messageOf(error) {
      if (error === null || error === undefined) return "未知错误";
      if (typeof error === "string") return error;
      return String(error.message || error);
    }

    function basename(value) {
      if (typeof value !== "string" || value.length === 0) return "";
      const parts = value.replace(/[\\/]+$/, "").split(/[\\/]/);
      return parts[parts.length - 1] || value;
    }

    function formatAgo(ms, texts) {
      if (!(ms >= 0)) return "";
      if (ms < 60000) return texts.just;
      const minutes = Math.floor(ms / 60000);
      if (minutes < 60) return texts.minutes(minutes);
      const hours = Math.floor(minutes / 60);
      if (hours < 24) return texts.hours(hours);
      return texts.days(Math.floor(hours / 24));
    }

    function formatStamp(ms, zh) {
      if (!(ms > 0)) return "";
      const date = new Date(ms);
      const pad = function (n) { return (n < 10 ? "0" : "") + n; };
      const time = pad(date.getHours()) + ":" + pad(date.getMinutes());
      if (zh) return (date.getMonth() + 1) + "月" + date.getDate() + "日 " + time;
      const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      return months[date.getMonth()] + " " + date.getDate() + ", " + time;
    }

    // ------------------------------------------------------------ 快照

    function normalizeRecord(value) {
      if (!value || typeof value !== "object") return null;
      const runId = Number(value.runId);
      if (!(runId > 0)) return null;
      return {
        runId: runId,
        at: Number(value.at) || 0,
        ids: Array.isArray(value.ids) ? value.ids.filter(function (id) { return typeof id === "string"; }) : [],
        hidden: Array.isArray(value.hidden) ? value.hidden.filter(function (id) { return typeof id === "string"; }) : [],
      };
    }

    function loadState() {
      try {
        const raw = window.localStorage.getItem(STORE_KEY);
        if (!raw) return { current: null, previous: null };
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return { current: null, previous: null };
        return { current: normalizeRecord(parsed.current), previous: normalizeRecord(parsed.previous) };
      } catch (_) {
        return { current: null, previous: null };
      }
    }

    function saveState(state) {
      try {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(state));
      } catch (_) {
        // 存不下就算了。
      }
    }

    /**
     * 进程换了（startedAt 变了）：上一份 current 变成 previous。
     * 纯函数，方便单独测试。
     */
    function migrateState(state, startedAt) {
      if (!state) return { current: null, previous: null };
      const current = state.current;
      if (current && current.runId !== startedAt) {
        return {
          current: null,
          previous: { runId: current.runId, at: current.at, ids: current.ids, hidden: [] },
        };
      }
      return state;
    }

    /** 只读 dsh-run-sessions 的进程内布局（被移除 / 手动顺序）。 */
    function readRunLayout() {
      try {
        const raw = window.localStorage.getItem(RUN_LAYOUT_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object") return null;
        return {
          startedAt: Number(parsed.startedAt) || 0,
          hidden: Array.isArray(parsed.hidden) ? parsed.hidden : [],
          order: Array.isArray(parsed.order) ? parsed.order : [],
        };
      } catch (_) {
        return null;
      }
    }

    /**
     * 这次启动的会话 id 列表：本次启动之后更新过、不是空会话，
     * 再按 dsh-run-sessions 的现场状态去掉被移除的、套用它的手动顺序。
     */
    function collectIds(sessions, startedAt, layout) {
      const ids = [];
      if (!sessions || !Array.isArray(sessions.ids) || !sessions.byId || !(startedAt > 0)) return ids;

      for (let i = 0; i < sessions.ids.length; i += 1) {
        const key = sessions.ids[i];
        const row = sessions.byId[key];
        if (!row) continue;
        const updated = Number(row.updatedAt) || 0;
        if (!(updated >= startedAt)) continue;
        if (row.blank === true) continue;
        ids.push(String(row.id || row.sessionId || key));
      }

      if (!layout || layout.startedAt !== startedAt) return ids;

      const hidden = new Set(layout.hidden);
      let list = ids.filter(function (id) { return !hidden.has(id); });
      if (layout.order.length > 0) {
        const rank = new Map();
        layout.order.forEach(function (id, index) { rank.set(id, index); });
        list = list.slice().sort(function (a, b) {
          const ra = rank.has(a) ? rank.get(a) : -1;
          const rb = rank.has(b) ? rank.get(b) : -1;
          return ra - rb;
        });
      }
      return list;
    }

    function createSnapshotStore(initial) {
      let state = initial;
      const listeners = new Set();
      return {
        getSnapshot: function () { return state; },
        subscribe: function (listener) {
          listeners.add(listener);
          return function () { listeners.delete(listener); };
        },
        update: function (next) {
          const value = next(state);
          if (value === state) return;
          state = value;
          saveState(state);
          listeners.forEach(function (listener) {
            try { listener(); } catch (_) { /* 忽略 */ }
          });
        },
      };
    }

    /** 运行期间持续把「本次启动」的列表写进 current。 */
    function startWriter(ctx, startedAt, store) {
      let timer = null;
      let stopped = false;

      const flush = function () {
        if (stopped) return;
        let sessions = null;
        try {
          sessions = ctx.sessions && ctx.sessions.list ? ctx.sessions.list.getSnapshot() : null;
        } catch (_) {
          return;
        }
        const ids = collectIds(sessions, startedAt, readRunLayout());
        store.update(function (state) {
          const current = state.current;
          if (current && current.runId === startedAt && current.ids.length === ids.length
            && current.ids.every(function (id, index) { return id === ids[index]; })) {
            return state;
          }
          return {
            current: { runId: startedAt, at: Date.now(), ids: ids },
            previous: state.previous,
          };
        });
      };

      const schedule = function () {
        if (stopped) return;
        if (timer !== null) clearTimeout(timer);
        timer = setTimeout(flush, WRITE_DEBOUNCE_MS);
      };

      let unsubscribe = null;
      try {
        const list = ctx.sessions && ctx.sessions.list;
        if (list && typeof list.subscribe === "function") unsubscribe = list.subscribe(schedule);
      } catch (_) {
        unsubscribe = null;
      }

      // 页面要走了（关窗 / 切后台）时补一次，尽量把「最后一次的列表」写下去。
      const onLeave = function () { flush(); };
      const onHide = function () { if (document.visibilityState === "hidden") flush(); };
      try {
        window.addEventListener("beforeunload", onLeave);
        window.addEventListener("pagehide", onLeave);
        document.addEventListener("visibilitychange", onHide);
      } catch (_) {
        // 加不上就只靠定时器。
      }

      const interval = setInterval(flush, WRITE_INTERVAL_MS);
      flush();

      return function () {
        stopped = true;
        if (timer !== null) clearTimeout(timer);
        clearInterval(interval);
        try {
          window.removeEventListener("beforeunload", onLeave);
          window.removeEventListener("pagehide", onLeave);
          document.removeEventListener("visibilitychange", onHide);
        } catch (_) {
          // 忽略。
        }
        try { if (typeof unsubscribe === "function") unsubscribe(); } catch (_) { /* 忽略 */ }
      };
    }

    // ------------------------------------------------------------ 小工具

    function useSnapshot(store) {
      const subscribe = React.useCallback(function (onChange) {
        if (!store || typeof store.subscribe !== "function") return function () {};
        const dispose = store.subscribe(onChange);
        return typeof dispose === "function" ? dispose : function () {};
      }, [store]);

      const getSnapshot = React.useCallback(function () {
        if (!store || typeof store.getSnapshot !== "function") return undefined;
        return store.getSnapshot();
      }, [store]);

      return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
    }

    function useNow(active) {
      const state = React.useState(Date.now());
      const now = state[0];
      const setNow = state[1];
      React.useEffect(function () {
        if (!active) return undefined;
        const timer = setInterval(function () { setNow(Date.now()); }, 30000);
        return function () { clearInterval(timer); };
      }, [active]);
      return now;
    }

    function workspaceIndex(workspaces) {
      const bySession = new Map();
      const items = workspaces && Array.isArray(workspaces.items) ? workspaces.items : [];
      items.forEach(function (workspace) {
        if (!workspace) return;
        const label = workspace.title || basename(workspace.path) || "";
        const sessionIds = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : [];
        sessionIds.forEach(function (id) { bySession.set(String(id), label); });
      });
      return bySession;
    }

    function currentSessionId(state) {
      if (!state) return null;
      const current = state.current;
      if (typeof current === "string") return current;
      if (current && typeof current === "object" && current.sessionId) return String(current.sessionId);
      if (Array.isArray(state.ids) && state.byId) {
        for (let i = 0; i < state.ids.length; i += 1) {
          const row = state.byId[state.ids[i]];
          if (row && row.retainedBy && (row.retainedBy.mainView || 0) > 0) return String(row.id || state.ids[i]);
        }
      }
      return null;
    }

    // ------------------------------------------------------------ 面板

    function createPanel(ctx, propsRef, openFromList, textStore, snapshotStore, clearSticky) {
      function Row(props) {
        const row = props.row;
        const texts = props.texts;
        const classes = ["dls-row"];
        if (props.selected) classes.push("is-current");
        return React.createElement(
          "button",
          {
            type: "button",
            className: classes.join(" "),
            "aria-current": props.selected ? "true" : undefined,
            title: row.title || texts.untitled,
            onClick: props.onOpen,
            onContextMenu: props.onContext,
          },
          React.createElement(
            "span",
            { className: "dls-title" },
            row.running ? React.createElement("span", { className: "dls-dot", "aria-hidden": "true" }) : null,
            React.createElement("span", { className: "dls-title-text" }, row.title || texts.untitled),
          ),
          React.createElement(
            "span",
            { className: "dls-meta" },
            row.workspace ? React.createElement("span", { className: "dls-meta-ws" }, row.workspace) : null,
            React.createElement("span", { className: "dls-meta-time" }, formatAgo(props.now - row.updated, texts)),
          ),
        );
      }

      function renderBody(props) {
        propsRef.current = props || null;

        const texts = useSnapshot(textStore);
        const snapshot = useSnapshot(snapshotStore);
        const sessions = useSnapshot(ctx.sessions && ctx.sessions.list);
        const workspaces = useSnapshot(ctx.workspaces && ctx.workspaces.list);
        const now = useNow(true);

        const panelRef = React.useRef(null);
        const menuRef = React.useRef(null);

        // 离开这个页签（面板卸载）就清掉「刚从本页签点开」的标记：
        // 否则那条会话会被一直认领，别处再打开它时侧栏会跳回来。
        React.useEffect(function () {
          return function () {
            if (typeof clearSticky === "function") clearSticky();
          };
        }, []);
        const menuState = React.useState(null);
        const menu = menuState[0];
        const setMenu = menuState[1];

        React.useEffect(function () {
          if (menu === null) return undefined;
          const onDown = function (event) {
            if (menuRef.current && menuRef.current.contains(event.target)) return;
            setMenu(null);
          };
          const onKey = function (event) {
            if (event.key === "Escape") setMenu(null);
          };
          document.addEventListener("mousedown", onDown, true);
          document.addEventListener("keydown", onKey, true);
          return function () {
            document.removeEventListener("mousedown", onDown, true);
            document.removeEventListener("keydown", onKey, true);
          };
        }, [menu]);

        const previous = snapshot ? snapshot.previous : null;
        const hidden = React.useMemo(function () {
          return new Set(previous && Array.isArray(previous.hidden) ? previous.hidden : []);
        }, [previous]);

        const rows = React.useMemo(function () {
          if (!previous) return [];
          const byId = sessions && sessions.byId ? sessions.byId : null;
          if (!byId) return [];
          const index = workspaceIndex(workspaces);
          const out = [];
          previous.ids.forEach(function (id) {
            if (hidden.has(id)) return;
            const row = byId[id];
            if (!row) return;
            const title = typeof row.title === "string" ? row.title.trim() : "";
            out.push({
              id: id,
              title: title,
              updated: Number(row.updatedAt) || 0,
              running: row.running === true,
              workspace: index.get(id) || basename(row.cwd),
            });
          });
          return out;
        }, [previous, hidden, sessions, workspaces]);

        const selectedId = React.useMemo(function () { return currentSessionId(sessions); }, [sessions]);

        const openRow = function (id) {
          setMenu(null);
          openFromList(id);
        };

        const openMenu = function (row) {
          return function (event) {
            event.preventDefault();
            event.stopPropagation();
            const panel = panelRef.current;
            let x = 6;
            let y = 6;
            if (panel) {
              const rect = panel.getBoundingClientRect();
              const width = 184;
              const height = 84;
              x = Math.max(4, Math.min(event.clientX - rect.left, Math.max(4, rect.width - width - 4)));
              y = Math.max(4, Math.min(event.clientY - rect.top, Math.max(4, rect.height - height - 4)));
            }
            setMenu({ id: row.id, x: x, y: y });
          };
        };

        const head = React.createElement(
          "div",
          { className: "dls-head" },
          React.createElement("span", { className: "dls-head-title" }, texts.heading),
          React.createElement("span", { className: "dls-head-meta" }, rows.length > 0 ? texts.count(rows.length) : ""),
        );

        const sub = previous && previous.at > 0
          ? React.createElement("div", { className: "dls-sub", title: new Date(previous.at).toLocaleString() }, texts.savedAt(formatStamp(previous.at, texts.zh)))
          : null;

        let body;
        if (previous === null) {
          body = React.createElement("div", { className: "dls-empty" }, texts.first);
        } else if (rows.length === 0) {
          body = React.createElement("div", { className: "dls-empty" }, texts.empty);
        } else {
          body = React.createElement(
            "div",
            { className: "dls-list", onScrollCapture: function () { setMenu(null); } },
            rows.map(function (row) {
              return React.createElement(Row, {
                key: row.id,
                row: row,
                now: now,
                texts: texts,
                selected: selectedId !== null && String(selectedId) === row.id,
                onOpen: function () { openRow(row.id); },
                onContext: openMenu(row),
              });
            }),
          );
        }

        const hiddenCount = previous && Array.isArray(previous.hidden) ? previous.hidden.length : 0;
        const footer = (previous !== null && hiddenCount > 0) || previous !== null
          ? React.createElement(
            "div",
            { className: "dls-foot" },
            React.createElement("span", null, hiddenCount > 0 ? texts.hiddenCount(hiddenCount) : ""),
            React.createElement(
              "span",
              { style: { display: "flex", gap: "10px" } },
              hiddenCount > 0
                ? React.createElement("button", {
                  type: "button",
                  className: "dls-link",
                  onClick: function () {
                    snapshotStore.update(function (state) {
                      if (!state.previous) return state;
                      return { current: state.current, previous: { runId: state.previous.runId, at: state.previous.at, ids: state.previous.ids, hidden: [] } };
                    });
                  },
                }, texts.restore)
                : null,
              React.createElement("button", {
                type: "button",
                className: "dls-link",
                onClick: function () {
                  snapshotStore.update(function (state) { return { current: state.current, previous: null }; });
                },
              }, texts.clear),
            ),
          )
          : null;

        const menuNode = menu === null
          ? null
          : React.createElement(
            "div",
            { className: "dls-menu", ref: menuRef, role: "menu", style: { left: menu.x + "px", top: menu.y + "px" } },
            React.createElement("button", {
              type: "button",
              role: "menuitem",
              className: "dls-menu-item",
              onClick: function () { setMenu(null); openFromList(menu.id); },
            }, texts.open),
            React.createElement("button", {
              type: "button",
              role: "menuitem",
              title: texts.removeHint,
              className: "dls-menu-item is-danger",
              onClick: function () {
                const id = menu.id;
                setMenu(null);
                snapshotStore.update(function (state) {
                  if (!state.previous) return state;
                  if (state.previous.hidden.indexOf(id) !== -1) return state;
                  return {
                    current: state.current,
                    previous: {
                      runId: state.previous.runId,
                      at: state.previous.at,
                      ids: state.previous.ids,
                      hidden: state.previous.hidden.concat([id]),
                    },
                  };
                });
              },
            }, texts.remove),
          );

        return React.createElement(
          "div",
          { className: "dls-panel", ref: panelRef, role: "tabpanel", "aria-label": texts.tab },
          head,
          sub,
          body,
          footer,
          menuNode,
        );
      }

      let BoundaryClass = null;
      let boundaryResolved = false;
      function boundary() {
        if (boundaryResolved) return BoundaryClass;
        boundaryResolved = true;
        if (typeof React.Component !== "function") return null;
        BoundaryClass = class Boundary extends React.Component {
          constructor(props) {
            super(props);
            this.state = { failed: false };
          }
          static getDerivedStateFromError() {
            return { failed: true };
          }
          componentDidCatch(error) {
            console.warn("last-run-sessions: 页签渲染失败，已降级", error);
          }
          render() {
            if (this.state.failed) return React.createElement("div", { className: "dls-empty" }, textStore.getSnapshot().failed);
            return this.props.children;
          }
        };
        return BoundaryClass;
      }

      return function LastRunPanel(props) {
        const content = renderBody(props || {});
        const Boundary = boundary();
        return Boundary === null ? content : React.createElement(Boundary, null, content);
      };
    }

    // ------------------------------------------------------------ 页签挂载

    function findTabRegistry(ctx) {
      try {
        const read = ctx.slots.entriesOfSlot || ctx.slots.entries;
        if (typeof read !== "function") return null;
        const entries = read.call(ctx.slots, "sidebar.workspaces") || [];
        for (let i = 0; i < entries.length; i += 1) {
          const entry = entries[i];
          if (!entry) continue;
          const registry = entry.__dshNativeTabs || (entry.component && entry.component.__dshNativeTabs);
          if (registry && typeof registry.insert === "function") return registry;
        }
      } catch (error) {
        console.warn("last-run-sessions: 读取侧栏槽位失败", messageOf(error));
      }
      return null;
    }

    function hasTab(registry) {
      try {
        if (typeof registry.getTabs !== "function") return false;
        const tabs = registry.getTabs() || [];
        for (let i = 0; i < tabs.length; i += 1) {
          if (tabs[i] && tabs[i].id === TAB_ID) return true;
        }
      } catch (_) {
        // 忽略。
      }
      return false;
    }

    /**
     * 本页签 order 比「频道」(20)、「本次启动」(30) 都大，im-connect 用 find() 选页签时
     * 它们会先命中。刚从本页签点开的那几秒里让它们不认领这个 id，其余时候原样透传。
     */
    function neutraliseOtherTabs(registry, isSticky) {
      if (typeof isSticky !== "function" || !registry) return;
      try {
        if (typeof registry.getTabs !== "function") return;
        const tabs = registry.getTabs() || [];
        for (let i = 0; i < tabs.length; i += 1) {
          const tab = tabs[i];
          if (!tab || tab.id === TAB_ID) continue;
          if (typeof tab.matchSession !== "function" || tab.__dlsPatched === true) continue;
          const original = tab.matchSession;
          tab.matchSession = function (id) {
            try {
              if (isSticky(id)) return false;
            } catch (_) {
              // 判断失败就按原逻辑。
            }
            return original.call(this, id);
          };
          tab.__dlsPatched = true;
        }
      } catch (_) {
        // 拿不到别的页签就算了：最坏是点开后侧栏切回「任务」。
      }
    }

    function mountTab(ctx, render, textStore, options) {
      let current = null;
      let stopped = false;
      let timer = null;

      const insert = function (force) {
        if (stopped) return true;
        const registry = findTabRegistry(ctx);
        if (!registry) return false;

        neutraliseOtherTabs(registry, options && options.isSticky);

        const label = textStore.getSnapshot().tab;
        const sameRegistry = current !== null && current.registry === registry;
        if (!force && sameRegistry && current.label === label && hasTab(registry)) return true;

        try {
          const tab = { id: TAB_ID, label: label, order: TAB_ORDER, render: render };
          if (options && typeof options.matchSession === "function") tab.matchSession = options.matchSession;
          const remove = registry.insert(tab);
          current = { registry: registry, remove: typeof remove === "function" ? remove : null, label: label };
          return true;
        } catch (error) {
          console.warn("last-run-sessions: 插入页签失败", messageOf(error));
          return false;
        }
      };

      const tick = function () {
        if (stopped) return;
        if (insert(false)) {
          if (timer !== null) {
            clearInterval(timer);
            timer = null;
          }
          return;
        }
        if (timer === null) {
          let attempts = 0;
          timer = setInterval(function () {
            attempts += 1;
            if (stopped || insert(false) || attempts > 120) {
              clearInterval(timer);
              timer = null;
            }
          }, 1000);
        }
      };

      tick();

      // DSH 4.0 的 sidebar.workspaces 包装组件和它挂的 __dshNativeTabs 注册表
      // 会在启动期间重建；注册表换了以后原来的页签就消失了。像 dsh-run-sessions
      // 一样订阅槽位变化并常驻巡检，注册表重建后自动把页签补回去。
      let unsubscribeSlots = null;
      try {
        if (typeof ctx.slots.subscribe === "function") {
          unsubscribeSlots = ctx.slots.subscribe("sidebar.workspaces", function () { insert(false); });
        }
      } catch (_) { /* 忽略：还有下面的巡检 */ }
      const keepAlive = setInterval(function () { insert(false); }, 5000);

      return {
        stop: function () {
          stopped = true;
          if (timer !== null) {
            clearInterval(timer);
            timer = null;
          }
          clearInterval(keepAlive);
          if (typeof unsubscribeSlots === "function") {
            try { unsubscribeSlots(); } catch (_) { /* 忽略 */ }
          }
          if (current && current.remove) {
            try { current.remove(); } catch (_) { /* 忽略 */ }
          }
          current = null;
        },
        refresh: function () { insert(true); },
      };
    }

    // ------------------------------------------------------------ 入口

    function apply(ctx) {
      try {
        ensureStyle();

        const propsRef = { current: null };
        const textStore = createTextStore(textsFor(detectZh()));
        const snapshotStore = createSnapshotStore(loadState());

        const locale = (function () {
          try {
            if (typeof ctx.get === "function") {
              const service = ctx.get("locale");
              if (service) return service;
            }
          } catch (_) {
            // 退回下面的属性读取。
          }
          try {
            return ctx.locale || null;
          } catch (_) {
            return null;
          }
        })();

        const applyLocale = function (snapshot) {
          const value = snapshot && typeof snapshot.active === "string" ? snapshot.active : "";
          const active = value.toLowerCase();
          if (!active) return;
          textStore.set(textsFor(active.indexOf("zh") === 0));
        };

        if (locale) {
          try {
            if (typeof locale.getSnapshot === "function") applyLocale(locale.getSnapshot());
            else if (typeof locale.getLocale === "function") applyLocale(locale.getLocale());
          } catch (_) {
            // 读不到就用兜底。
          }
        }

        const openSession = function (id) {
          const props = propsRef.current;
          if (props) {
            try {
              if (typeof props.openSession === "function") return props.openSession(id);
              if (typeof props.open === "function") return props.open(id);
            } catch (error) {
              console.warn("last-run-sessions: 打开会话失败", messageOf(error));
            }
          }
          try {
            const ui = typeof ctx.get === "function" ? ctx.get("uiWorkspace") : null;
            if (ui && typeof ui.openSession === "function") return ui.openSession(id);
          } catch (error) {
            console.warn("last-run-sessions: 打开会话失败", messageOf(error));
          }
          return undefined;
        };

        let stickySession = null;
        let stickyAt = 0;

        const openFromList = function (id) {
          stickySession = String(id);
          stickyAt = Date.now();
          openSession(id);
        };

        const isStickySession = function (id) {
          if (stickySession === null) return false;
          // 只认「刚刚从本页签点开的那一条」：以前这里是 5 秒内任意 id 都认，
          // 于是「本次启动」里点开同一条会话时会被本页签抢走，侧栏跳到这里。
          if (String(id) !== stickySession) return false;
          if (Date.now() - stickyAt > 5000) {
            stickySession = null;
            stickyAt = 0;
            return false;
          }
          return true;
        };

        const clearSticky = function () {
          stickySession = null;
          stickyAt = 0;
        };

        const Panel = createPanel(ctx, propsRef, openFromList, textStore, snapshotStore, clearSticky);
        const render = function (props) { return React.createElement(Panel, props || {}); };
        const mounted = mountTab(ctx, render, textStore, {
          matchSession: isStickySession,
          isSticky: isStickySession,
        });

        let unsubscribeLocale = null;
        if (locale && typeof locale.subscribe === "function") {
          try {
            unsubscribeLocale = locale.subscribe(function (snapshot) {
              applyLocale(snapshot);
              try { mounted.refresh(); } catch (_) { /* 忽略 */ }
            });
          } catch (_) {
            // 订阅失败只是语言不能实时切换。
          }
        }

        setTimeout(function () { try { mounted.refresh(); } catch (_) { /* 忽略 */ } }, 800);

        let stopWriter = function () {};
        let disposed = false;

        const boot = function () {
          if (disposed) return;
          fetch(STATE_URL, { headers: { accept: "application/json" }, cache: "no-store" })
            .then(function (response) {
              if (!response.ok) throw new Error("HTTP " + response.status);
              return response.json();
            })
            .then(function (data) {
              if (disposed) return;
              const startedAt = Number(data && data.startedAt);
              if (!(startedAt > 0)) throw new Error("缺少 startedAt");
              snapshotStore.update(function (state) { return migrateState(state, startedAt); });
              stopWriter = startWriter(ctx, startedAt, snapshotStore);
            })
            .catch(function (error) {
              console.warn("last-run-sessions: 读取启动时间失败，页签只显示已有记录", messageOf(error));
            });
        };

        boot();

        return function () {
          disposed = true;
          try { stopWriter(); } catch (_) { /* 忽略 */ }
          if (typeof unsubscribeLocale === "function") {
            try { unsubscribeLocale(); } catch (_) { /* 忽略 */ }
          }
          mounted.stop();
        };
      } catch (error) {
        console.warn("last-run-sessions: 初始化失败，已跳过", messageOf(error));
        return function () {};
      }
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.__test = {
      createPanel: createPanel,
      collectIds: collectIds,
      migrateState: migrateState,
      formatAgo: formatAgo,
      formatStamp: formatStamp,
      textsFor: textsFor,
    };

    return module.exports;
  },
});
