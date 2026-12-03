/**
 * dsh-last-run-sessions（宿主侧）
 *
 * 只提供一个只读接口，告诉页面「这个进程是什么时候启动的」：
 *   GET /api/dsh-last-run-sessions/state -> { startedAt, now, pid }
 *
 * 页面拿它当「本次运行」的标识：启动时间变了，就说明换了一个进程，
 * 上一份快照才有资格叫「上次启动」。
 *
 * @module dsh-last-run-sessions
 */

const ROUTE = "/api/dsh-last-run-sessions/state";

/** 模块被宿主 import 的时刻就是这个进程的启动时刻。 */
const STARTED_AT = Date.now();

export const name = "dsh-last-run-sessions";

export const inject = ["webServer"];

export function apply(ctx) {
  try {
    const unregister = ctx.webServer.register({
      kind: "exact",
      path: ROUTE,
      handler: (request, response) => {
        if (request.method !== "GET" && request.method !== "HEAD") {
          response.writeHead(405, { allow: "GET, HEAD", "content-type": "application/json; charset=utf-8" });
          response.end(JSON.stringify({ error: "method not allowed" }));
          return;
        }
        const body = JSON.stringify({ startedAt: STARTED_AT, now: Date.now(), pid: process.pid });
        response.writeHead(200, {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        });
        if (request.method === "HEAD") response.end();
        else response.end(body);
      },
    });
    ctx.logger?.debug?.("last-run-sessions: 本次启动时间 " + new Date(STARTED_AT).toISOString());
    return typeof unregister === "function" ? unregister : () => {};
  } catch (error) {
    ctx.logger?.warn?.("last-run-sessions: 注册接口失败，已跳过：" + String(error && error.message ? error.message : error));
    return () => {};
  }
}
