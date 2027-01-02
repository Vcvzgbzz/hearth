/**
 * Everything the route table does not claim, proxied to a backend as it came: `/v1/embeddings`,
 * llama-swap's own paths, and paths a backend declares under `routes`, which queue like chat.
 */
import { inScope } from "../access/admit.js";
import { PeerStatusError, QueueFullError, Refusal } from "../errors.js";
import { backendAuth } from "../config/backends.js";
import { KEY_REFUSED, backendAnswered, deliveredWhole, fail, headersOf, jobId, pipeThrough, refusedKey } from "../wire/http.js";
import { multipartField, replaceMultipartField } from "../wire/multipart.js";
import type { BackendSlot } from "../queue/pool.js";
import { type Traced, firstByte, notRun } from "../observe/requestlog.js";
import { meter } from "../observe/usage.js";
import { LENT_PATHS } from "../peers/lending.js";
import { type Resolution, type World, mayLeave, resolve } from "../routing/route.js";
import { send } from "../wire/upstream.js";
import type { Call, RouteContext } from "./context.js";

export function passthroughRoutes(ctx: RouteContext) {
  const { cfg, log, pool, peers, canary, callers, limits, worlds, requests, readBody, degraded, backendDeadline } = ctx;

  /** The text-completion paths a relayed answer is worth watching on, with or without an `/upstream/<model>` prefix. */
  const COMPLETION_PATH = /^\/(?:v1\/(?:completions|chat\/completions|responses)|completion)$/;

  /** A passthrough path with llama-swap's `/upstream/<model>` prefix removed. */
  function stripUpstream(path: string): string {
    return path.replace(/^\/upstream\/[^/]+/, "");
  }

  /** The body with its `model` field renamed; anything that is not a JSON object goes through untouched. */
  function withModel(body: Buffer | undefined, model: string): Buffer | undefined {
    if (!body || body.length === 0) return body;
    try {
      const parsed = JSON.parse(body.toString()) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return body;
      return Buffer.from(JSON.stringify({ ...(parsed as Record<string, unknown>), model }));
    } catch {
      return body;
    }
  }

  /** The body naming `model`, in a form's field or a JSON body's. */
  function renamed(body: Buffer | undefined, form: string | null, model: string): Buffer | undefined {
    return form !== null && body ? replaceMultipartField(body, form, "model", model) ?? body : withModel(body, model);
  }

  /** May a peer send work on this path at all: one every lender takes, or one a backend here declares and queues. */
  function lentPath(pathname: string): boolean {
    return LENT_PATHS.includes(pathname) || pool.models.forPath(pathname)?.rule.queue === true;
  }

  /**
   * A borrower's request on a path this node lends: held to what its chat is (lent to it, its day, its
   * hour, its jobs at once), queued in the peers' lane, and run here, never routed onward. `named` is
   * the model its body names, if it names one.
   */
  async function routeLent(c: Call, peer: string, body: Buffer | undefined, named: string | undefined, form: string | null): Promise<void> {
    const { req, res, url } = c;
    try {
      const routed = pool.models.forPath(url.pathname);
      // A path with no name in it is asked for by the model its route names.
      const model = named ?? (routed && !LENT_PATHS.includes(url.pathname) ? routed.rule.model : "");
      // The backend that declares the path runs it when the model is its own.
      const own = routed !== undefined && (model === routed.rule.model || pool.models.owns(routed.slot, model));
      try {
        limits.admit(c, model);
        const sick = degraded(model);
        if (sick) throw sick;
        if (!own && !LENT_PATHS.includes(url.pathname)) throw new Refusal(404, `"${model}" is not offered on ${url.pathname}`);
      } catch (e) {
        requests.refused(c, model, e);
        throw e;
      }
      const fb = own ? routed.rule.fallback : null;
      const spare = fb ? pool.get(fb.backend) : undefined;
      // Where it runs, and after that where its route falls back to, as for a request of this node's own.
      const tries: { slot: BackendSlot; model: string }[] = [{ slot: own ? routed.slot : pool.models.for(model), model }];
      if (fb && spare) tries.push({ slot: spare, model: fb.model });
      // A peer running a model here is that model in use.
      worlds.using(model, res);
      const ctrl = new AbortController();
      res.on("close", () => {
        if (!res.writableEnded && !deliveredWhole(res)) ctrl.abort();
      });
      const lane = cfg.peerLane;
      // The borrower's token is for this node: a backend gets its own key or none.
      const { authorization: _theirs, ...headers } = callers.headersFor(req);
      for (const [i, at] of tries.entries()) {
        const last = i === tries.length - 1;
        const wire = pool.models.outboundId(at.model);
        // A body that named its model names the one that runs; one that named none is left as it came.
        const sendBody = named === undefined || wire === named ? body : renamed(body, form, wire);
        const t = firstByte(res, { ...notRun(), meter: meter(res, true) });
        const fields = { model: at.model, lane, target: "local", forPeer: peer, backend: at.slot.name, path: c.path };
        let status = 0;
        try {
          await at.slot.scheduler.submit(
            { lane, model: at.model, caller: c.caller, ...limits.capFor(peer, model), signal: ctrl.signal },
            async () => {
              t.startedAt = Date.now();
              const up = await send(`${at.slot.cfg.url}${c.path}${url.search}`, {
                method: "POST",
                ...(sendBody && sendBody.length > 0 ? { raw: sendBody } : {}),
                headers: { ...headers, ...backendAuth(at.slot.cfg.format, at.slot.cfg.key, at.slot.cfg.headers) } as Record<string, string>,
                signal: ctrl.signal,
                ...backendDeadline(at.slot.cfg),
              });
              if (at.slot.cfg.key && refusedKey(up.status)) {
                up.body.resume();
                throw new Refusal(502, KEY_REFUSED, "server_error");
              }
              // A 5xx is not relayed while the route's fallback is still to try.
              if (!last && up.status >= 500) {
                up.body.resume();
                throw new Error(`${at.slot.name} answered ${up.status}`);
              }
              status = await pipeThrough(up, res);
            },
          );
        } catch (e) {
          // A full lane is back-pressure, a closed socket has nobody to answer, and a started reply cannot be restarted.
          if (last || e instanceof QueueFullError || ctrl.signal.aborted || res.headersSent) {
            requests.record(t, fields, false, e);
            throw e;
          }
          log.warn("route.fallback", { path: c.path, from: at.slot.name, to: tries[i + 1]!.slot.name, model: tries[i + 1]!.model, detail: e instanceof Error ? e.message : String(e) });
          continue;
        }
        requests.record(t, { ...fields, ...(status >= 400 ? { status } : {}) }, status < 400, status >= 400 ? backendAnswered(status, res) : undefined);
        return;
      }
    } catch (e) {
      fail(res, e);
    }
  }

  async function routeEmbeddings(c: Call): Promise<void> {
    if (c.models !== null) {
      try {
        c.body = await readBody(c.req);
      } catch (e) {
        fail(c.res, e);
        return;
      }
      let model = "";
      try {
        const parsed = JSON.parse(c.body.toString()) as { model?: unknown };
        if (typeof parsed.model === "string") model = parsed.model;
      } catch {
        // Unreadable: refused below as naming no model.
      }
      if (model === "" || !inScope(c.models, model, (n: string) => limits.isType(n))) {
        fail(c.res, new Refusal(403, model === "" ? "this key needs a request that names a model" : `this key may not run "${model}"`, "permission_error"));
        return;
      }
    }
    return routePassthrough(c);
  }

  /** Everything not claimed above, proxied to a backend as-is. */
  async function routePassthrough(c: Call): Promise<void> {
    const { req, res, url } = c;
    // Both may be rewritten below, when the name a path carries turns out to be one a flow takes.
    let path = c.path;
    let pathname = url.pathname;
    // Everything else is proxied as-is and unqueued (llama-swap's /unload, /running, /upstream/...),
    // unless `backends[].routes` names the path, in which case hearth is its admission control.
    const who = c.caller;
    // A peer's token opens the paths this node lends on and no other, and is turned away before its body is read.
    if (c.peer !== null && !lentPath(pathname)) return fail(res, new Refusal(401, "unauthorized", "authentication_error"));
    let body: Buffer | undefined;
    try {
      body = c.body ?? (req.method === "GET" || req.method === "HEAD" ? undefined : await readBody(req));
    } catch (e) {
      fail(res, e);
      return;
    }
    // A declared route wins over every heuristic below it, being the only
    // statement here the operator actually made.

    // The model from the /upstream/<model>/ path or the body, else the first backend. A form upload
    // (/v1/audio/transcriptions) names its model in a multipart field rather than in JSON.
    const viaPath = /^\/upstream\/([^/]+)\//.exec(path)?.[1];
    const contentType = req.headers["content-type"] ?? "";
    const isForm = /^\s*multipart\/form-data\b/i.test(contentType);
    let viaBody: string | undefined;
    if (body && body.length > 0) {
      if (isForm) {
        viaBody = multipartField(body, contentType, "model");
      } else {
        try {
          const parsed = JSON.parse(body.toString()) as { model?: unknown };
          if (typeof parsed.model === "string") viaBody = parsed.model;
        } catch {
          // Not JSON, or not ours to understand. The fallback covers it.
        }
      }
    }
    // A peer's work is run here as it asked for it: its flows are its own, and ours do not send it on.
    if (c.peer !== null) return routeLent(c, c.peer, body, viaBody, isForm ? contentType : null);

    const ctrl = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded && !deliveredWhole(res)) ctrl.abort();
    });
    // Work that names its model may be a peer's to run, when the name's flow says so: on a path every
    // lender takes the body names it, and on any other the `/upstream/<model>/` segment does.
    const lentName = req.method !== "POST" ? undefined : LENT_PATHS.includes(pathname) ? viaBody : viaPath;
    const lendable = lentName !== undefined;
    /** Set once the key's limits have counted this request, so a peer's failure does not count it twice. */
    let limited = false;
    /**
     * Run it on the peer its flow chose. Null once the peer has answered; else where the flow sends it
     * with peers out of the picture, which is somewhere here. Throws when there is nowhere.
     */
    const onPeer = async (name: string, world: World, r: Extract<Resolution, { target: "peer" }>): Promise<Resolution | null> => {
      const peer = peers.config(r.peer)!;
      const home = (): Resolution => resolve(name, { ...world, noPeers: true });
      // A path that carries the name carries the peer's id for it on the way out.
      const theirPath = viaPath === undefined ? pathname : pathname.replace(`/upstream/${viaPath}/`, `/upstream/${encodeURIComponent(r.theirModel)}/`);
      if (!peers.takes(r.peer, theirPath)) {
        const back = home();
        if (back.target === "local") return back;
        throw new Refusal(503, `${name} is not being run: its flow sends it to ${r.peer}, which does not take ${theirPath} from a peer`, "server_error");
      }
      limits.withinLimits(who);
      limited = true;
      limits.withinModelLimits(who, name, false);
      worlds.settle(r, name, who);
      // Queued against the backend the work would run on here, as chat sent to a peer is: it takes no slot.
      const slot = pool.models.forPath(pathname)?.slot ?? pool.models.for(r.model);
      const counted = limits.keyLimitOf(who, r.model).keyLimit !== undefined;
      if (counted) pool.tally.started(who, r.model);
      const t = firstByte(res, { ...notRun(), meter: meter(res, true) });
      const fields = { model: r.model, lane: world.lane, caller: who, backend: slot.name, target: "peer", peer: peer.name, path };
      const route: Traced = { asked: name, path: r.path, reason: r.reason, router: worlds.routerNameOf(who), actions: r.actions.map((a) => a.name) };
      try {
        await slot.scheduler.submit(
          { lane: world.lane, model: r.model, caller: who, ...limits.peerCapOf(who, r.model), offbox: true, peer: r.peer, signal: ctrl.signal, ...(jobId(req) ? { id: jobId(req)! } : {}) },
          async () => {
            t.startedAt = Date.now();
            const over = peers.sent(peer.name, r.theirModel);
            try {
              // A body that named the model names the peer's id for it; one that named none is left as it came.
              const sendBody = viaBody === name ? renamed(body, isForm ? contentType : null, r.theirModel) : body;
              const up = await send(`${peer.url}${theirPath}${url.search}`, {
                method: "POST",
                ...(sendBody && sendBody.length > 0 ? { raw: sendBody } : {}),
                // The caller's headers, with the token this node borrows on in place of whatever it carried.
                headers: { ...callers.headersFor(req), authorization: `Bearer ${peer.token}` } as Record<string, string>,
                signal: ctrl.signal,
                ...(cfg.peerFirstByteMs > 0 ? { headersTimeoutMs: cfg.peerFirstByteMs } : {}),
                ...(cfg.backendIdleMs > 0 ? { idleTimeoutMs: cfg.backendIdleMs } : {}),
              });
              if (!up.ok) {
                const detail = await up.text();
                if (up.status === 429) peers.rateCapped(peer.name, r.theirModel, up.headers["retry-after"]);
                throw new PeerStatusError(peer.name, up.status, detail.slice(0, 200));
              }
              peers.served(peer.name);
              await pipeThrough(up, res);
            } finally {
              over();
            }
          },
        );
      } catch (e) {
        // A full lane is back-pressure, a closed socket has nobody to answer, and a started reply cannot be restarted.
        const back = e instanceof QueueFullError || ctrl.signal.aborted || res.headersSent ? null : home();
        if (back?.target !== "local") {
          requests.record(t, fields, false, e, route);
          throw e;
        }
        log.warn("route.peer_failed_retrying_local", { path, model: r.model, peer: peer.name, error: e instanceof Error ? e.message : String(e) });
        return back;
      } finally {
        if (counted) pool.tally.ended(who, r.model);
      }
      requests.record(t, { ...fields, offbox: true }, true, undefined, route);
      return null;
    };

    // Work that queues is asked for by name as chat is, and the name's flow says which model runs it. The
    // name is the `{model}` segment of the path or the model in the body; a path that carries neither is
    // asked for by the flow that takes it, else by the model its route names.
    let routed = pool.models.forPath(pathname);
    const held = pool.models.named(pathname);
    // For a request a flow decided: the name it went by, how to ask its flow again without what just failed,
    // and the backend its line named when that is not the one that declares the path.
    let flowed: string | null = null;
    let again: ((failed: readonly string[]) => ReturnType<typeof resolve>) | null = null;
    let runOn: BackendSlot | undefined;
    let picked: string | undefined;
    /** What routing decided, for the request's trace. */
    let decided: Traced = c.peer === null ? { router: worlds.routerNameOf(who) } : {};
    /**
     * The backend that can run a model on this path: the one that declares the path, its route's
     * fallback, or another that serves the model and either declares the path too or declares none.
     */
    const placeOf = (model: string): BackendSlot | undefined => {
      if (!routed) return undefined;
      // The model a route names is its backend's whether or not the backend lists it.
      if (model === routed.rule.model || pool.models.owns(routed.slot, model)) return routed.slot;
      const fb = routed.rule.fallback ? pool.get(routed.rule.fallback.backend) : undefined;
      if (fb && pool.models.owns(fb, model)) return fb;
      return pool.all().find((b) => pool.models.owns(b, model) && (b.cfg.routes.length === 0 || b.cfg.routes.some((x) => x.path === pathname)));
    };
    if (c.peer === null && (held !== undefined || routed?.rule.queue === true)) {
      const rules = worlds.rulesFor(who).flows;
      const taker = Object.values(rules).find((f) => !f.off && f.takes?.includes(held?.path ?? pathname));
      const name = held?.name ?? viaBody ?? taker?.inputs[0] ?? routed!.rule.model;
      const world: World = { ...worlds.worldFor(who, routed?.rule.lane ?? Object.keys(cfg.scheduler.lanes)[0]!, undefined, worlds.rulesFor(who), headersOf(req)), path: held?.path ?? pathname };
      if (lendable && mayLeave(worlds.rulesFor(who), name)) await peers.ensureFresh();
      let r = resolve(name, world);
      decided = { asked: name, path: r.path, reason: r.reason, router: worlds.routerNameOf(who), actions: r.actions.map((a) => a.name) };
      const refuse = (status: number, why: string) => fail(res, new Refusal(status, why, status === 404 ? "invalid_request_error" : "server_error"));
      if (r.unlisted) return refuse(404, r.reason);
      // A type that says which paths it takes is not offered on any other.
      const takes = rules[r.via[0] ?? ""]?.takes;
      if (takes && !takes.includes(held?.path ?? pathname)) return refuse(404, `"${name}" is not offered on ${held?.path ?? pathname}: it takes ${takes.join(", ")}`);
      if (r.target === "unavailable") return refuse(503, `${name} is not being run: ${r.reason}`);
      if (r.target === "peer") {
        if (name !== lentName) return refuse(503, `${name} is not being run: its flow sends it to a peer, and ${pathname} does not go to a peer`);
        try {
          const back = await onPeer(name, world, r);
          if (back === null) return;
          r = back;
          decided = { ...decided, path: r.path, reason: r.reason, actions: r.actions.map((a) => a.name) };
        } catch (e) {
          return fail(res, e);
        }
      }
      worlds.settle(r, name, who);
      if (r.model !== name) {
        if (held) {
          pathname = held.as(r.model);
          path = pathname;
          routed = pool.models.forPath(pathname);
          if (!routed) return refuse(503, `${name} is not being run: its flow sends it to ${r.model}, which does not answer ${held.path}`);
        } else {
          // The model the flow picked has to be one this path can run, here or on another backend.
          const at = placeOf(r.model);
          if (!at) return refuse(503, `${name} is not being run: its flow sends it to ${r.model}, which does not answer ${pathname}`);
          if (at !== routed!.slot) runOn = at;
          picked = r.model;
          // A body that named what it asked for names the model instead; one that named nothing is left as it came.
          if (viaBody !== undefined && body) {
            viaBody = r.model;
            body = isForm ? replaceMultipartField(body, contentType, "model", r.model) ?? body : withModel(body, r.model) ?? body;
          }
        }
      }
      if (r.path.length > 0) {
        flowed = name;
        again = (failed) => resolve(name, { ...world, noPeers: true, skip: new Set(failed) });
      }
    }

    // A lent path no backend here declares still goes to a peer when the name's flow sends it there;
    // any other name on it is proxied as it always was.
    if (lentName !== undefined && held === undefined && routed?.rule.queue !== true && mayLeave(worlds.rulesFor(who), lentName)) {
      await peers.ensureFresh();
      const world: World = { ...worlds.worldFor(who, routed?.rule.lane ?? Object.keys(cfg.scheduler.lanes)[0]!, undefined, worlds.rulesFor(who), headersOf(req)), path: pathname };
      const r = resolve(lentName, world);
      try {
        if (r.target === "peer") {
          const back = await onPeer(lentName, world, r);
          if (back === null) return;
          // The peer could not take it: the line that runs here names the model, as it would for chat.
          if (viaBody === lentName && back.model !== viaBody) {
            viaBody = back.model;
            body = renamed(body, isForm ? contentType : null, back.model);
          }
        } else if (r.target === "unavailable" && !r.unlisted) {
          throw new Refusal(503, `${lentName} is not being run: ${r.reason}`, "server_error");
        }
      } catch (e) {
        return fail(res, e);
      }
    }

    // What the caller asked for, kept apart from the backend `named` picks.
    const asked = viaPath ?? viaBody;
    // A degraded model is out of rotation on EVERY door, not only the chat one.
    // `/v1/completions`, the declared routed paths and llama-swap's
    // `/upstream/<model>/...` all reach the same seat, and an answer of `!!!!`
    // costs the caller just as much there. `asked` is already resolved above —
    // from the path or the body — so this reads nothing new.
    const sick = asked === undefined ? null : degraded(asked);
    if (sick) {
      fail(res, sick);
      return;
    }
    const named = routed ? undefined : asked;
    const target = routed ? routed.slot : named ? pool.models.for(named) : pool.first();
    if (named && !pool.single) {
      log.debug("passthrough.resolved", { path, model: named, backend: target.name });
    }

    // The one exception to verbatim forwarding: an aliased `model` field (or /upstream path segment)
    // is rewritten, or the backend 404s the advertised id.
    let outBody = body;
    let outPath = path;
    if (asked) {
      const wire = pool.models.outboundId(asked);
      if (wire !== asked) {
        if (viaPath) {
          outPath = path.replace(`/upstream/${viaPath}/`, `/upstream/${wire}/`);
        } else if (body && body.length > 0 && isForm) {
          // Only the one field changes; the file part is never decoded or re-encoded.
          outBody = replaceMultipartField(body, contentType, "model", wire) ?? body;
        } else if (body && body.length > 0) {
          try {
            const parsed = JSON.parse(body.toString()) as Record<string, unknown>;
            outBody = Buffer.from(JSON.stringify({ ...parsed, model: wire }));
          } catch {
            // Unparseable bodies are forwarded untouched, exactly as before.
          }
        }
        log.debug("passthrough.aliased", { path, from: asked, to: wire });
      }
    }

    // A completion relayed down here is watched exactly as one on the chat
    // route is, so a legacy `/v1/completions` — or `/upstream/<model>/v1/…` —
    // answer of `!!!!` is counted rather than passed by. Only text-completion
    // paths: judging a rerank score or an image as "the model's words" would be
    // inventing a verdict about something that is not an answer.
    const watchable = COMPLETION_PATH.test(stripUpstream(path));

    // `orFail` turns a 5xx into a throw before anything is relayed, so a route with a fallback can still use it.
    const proxy = async (to: BackendSlot = target, sendBody = outBody, orFail = false): Promise<void> => {
      const up = await send(`${to.cfg.url}${outPath}${url.search}`, {
        method: req.method ?? "GET",
        ...(sendBody && sendBody.length > 0 ? { raw: sendBody } : {}),
        // Client headers minus hop-by-hop, and minus our own key if that is what it carries.
        // A backend with a key of its own is sent that, whatever the client carried.
        headers: { ...callers.headersFor(req), ...backendAuth(to.cfg.format, to.cfg.key, to.cfg.headers) } as Record<string, string>,
        signal: ctrl.signal,
        ...backendDeadline(to.cfg),
      });
      log.debug("passthrough", { path, status: up.status });
      if (to.cfg.key && refusedKey(up.status)) {
        up.body.resume();
        throw new Refusal(502, KEY_REFUSED, "server_error");
      }
      if (orFail && up.status >= 500) {
        up.body.resume();
        throw new Error(`${to.name} answered ${up.status}`);
      }
      // Watched on the backend actually used: a declared route may fall back to
      // a spare, and the label has to be the one that answered.
      await pipeThrough(up, res, watchable ? canary?.watchRelay(asked, to.name, up.headers["content-type"]) : undefined);
    };

    try {
      // `queue: false` routes (progress, job lists) go straight through.
      if (routed?.rule.queue) {
        if (!limited) limits.withinLimits(who);
        const { lane } = routed.rule;
        // Two models can share one routed path; each queues as itself.
        const model = pool.models.routedModel(routed.slot, routed.rule, asked);
        // Queued on the backend that runs it, and recorded in history like any local use.
        const run = async (to: BackendSlot, as: string, sendBody: Buffer | undefined, orFail: boolean): Promise<void> => {
          // A routed path's answer is counted where it reports `usage` (embeddings do); audio or a file is not guessed at.
          const t = firstByte(res, { ...notRun(), meter: meter(res, true) });
          const route: Traced = { ...decided, ...(failed.length > 0 && failed[0] !== as ? { fallbackFrom: failed[0] } : {}) };
          try {
            await to.scheduler.submit(
              { lane, model: as, caller: who, ...limits.keyLimitOf(who, as), maxPerCaller: limits.capOf(who, as), signal: ctrl.signal, ...(jobId(req) ? { id: jobId(req)! } : {}) },
              async () => {
                t.startedAt = Date.now();
                await proxy(to, sendBody, orFail);
              },
            );
          } catch (e) {
            requests.record(t, { model: as, lane, caller: who, backend: to.name, target: "local", path }, false, e, route);
            throw e;
          }
          requests.record(t, { model: as, lane, caller: who, backend: to.name, target: "local", path }, true, undefined, route);
        };
        // A strict router's callers get the model its line names or its failure: no next line, no route fallback.
        const strict = worlds.routerOf(who)?.strict === true;
        const fb = strict ? undefined : routed.rule.fallback;
        const spare = fb ? pool.get(fb.backend) : undefined;
        // A line that names a model on another backend runs there; a name only the fallback serves is a choice, not a failure.
        let to = runOn ?? (spare && asked !== undefined && asked !== model && pool.models.owns(spare, asked) ? spare : target);
        let as = to === target ? model : picked ?? asked ?? model;
        let sendBody = outBody;
        const failed: string[] = [];
        let fellBack = to === spare;
        const renamed = (m: string): Buffer | undefined => {
          // A form names its model in a field, which is rewritten as a JSON body's is.
          const wire = pool.models.outboundId(m);
          return isForm && body ? replaceMultipartField(body, contentType, "model", wire) ?? body : withModel(body, wire);
        };
        for (;;) {
          // What is left if this fails before anything reaches the client: the flow's next line that ends at a
          // model this path can run, as a chat flow's would, and after the last of those the route's own fallback.
          const next = !strict && again ? again([...failed, as]) : null;
          const usable = next && next.target === "local" && next.model !== as && !failed.includes(next.model);
          // A path with the model in it runs the next line at that path for its model.
          const line = !usable ? undefined : held ? pool.models.forPath(held.as(next.model))?.slot : placeOf(next.model);
          const more = line ? { slot: line, model: next!.model, line: next }
            : spare && fb && !fellBack ? { slot: spare, model: fb.model, line: null } : null;
          // Outside the try: a refusal here is the answer, not a reason to try the next line.
          limits.withinModelLimits(who, as, false);
          try {
            await run(to, as, sendBody, more !== null);
            break;
          } catch (e) {
            // A full lane is back-pressure, a closed socket has nobody to answer, and a started reply cannot be restarted.
            if (!more || e instanceof QueueFullError || ctrl.signal.aborted || res.headersSent) throw e;
            log.warn(more.line ? "route.next_line" : "route.fallback", {
              path, from: to.name, to: more.slot.name, model: more.model,
              detail: e instanceof Error ? e.message : String(e),
            });
            failed.push(as);
            if (more.line && flowed !== null) {
              worlds.settle(more.line, flowed, who);
              decided = { ...decided, path: more.line.path, reason: more.line.reason, actions: more.line.actions.map((a) => a.name) };
            } else fellBack = true;
            if (held && more.line) outPath = held.as(more.model);
            [to, as, sendBody] = [more.slot, more.model, held && more.line ? sendBody : renamed(more.model)];
          }
        }
      } else if (routed) {
        // A declared `queue: false` path — a progress endpoint polled WHILE the
        // work it asks about holds the slot. Counting those would draw traffic
        // for the polling, not the working.
        await proxy();
      } else {
        // Unqueued, but a request that names a model spends it: the key's limits hold here too.
        if (named) {
          if (!limited) limits.withinLimits(who);
          limits.withinModelLimits(who, named);
        }
        const mark = { id: `p${++proxySeq}`, backend: target.name, model: named ?? null };
        proxying.add(mark);
        try {
          await proxy();
        } finally {
          // finally, not after the await: an aborted or failed proxy must not
          // leave a phantom request on the page forever.
          proxying.delete(mark);
        }
      }
    } catch (e) {
      fail(res, e);
    }
  }


  /** Requests proxied right now without queueing, counted for the console only; admission is unchanged. */
  let proxySeq = 0;
  const proxying = new Set<{ id: string; backend: string; model: string | null }>();

  return { routeEmbeddings, routePassthrough, proxying };
}
