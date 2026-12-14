// This adapter is deliberately restricted to the loopback prototype. Hosted play
// needs an authenticated membership/seat transport supplied to the mount API.
export function createLocalChessTransport({ location = window.location, apiBase = '/api', fetch: send = window.fetch.bind(window) } = {}) {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return null;
  const base = new URL(apiBase, location.href);
  if (base.origin !== location.origin || base.search || base.hash) throw new Error('Local chess transport must use the same origin.');
  const url = route => `${base.href.replace(/\/$/, '')}${route}`;
  const transport = {
    kind: 'local-seat',
    async request(route, { body, seat, signal } = {}) {
      const options = {
        method: body === undefined ? 'GET' : 'POST', signal, credentials: 'same-origin',
        headers: { 'content-type': 'application/json', ...(seat ? { authorization: `Bearer ${seat.token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      };
      // A dropped POST can fail either side of the server commit. Only match
      // commands have durable action receipts. One retry reuses the same ID,
      // revision, seat and serialized move so a lost reply cannot double-play.
      const replayable = seat && (route === `/matches/${seat.id}/moves` ? body?.moveId :
        route === `/matches/${seat.id}/actions` ? body?.actionId : null);
      try { return await send(url(route), options); }
      catch (error) {
        if (!replayable || signal?.aborted || !['TypeError', 'NetworkError'].includes(error?.name)) throw error;
        return send(url(route), options);
      }
    },
    events(seat, { signal } = {}) {
      return send(url(`/matches/${seat.id}/events`), { signal, credentials: 'same-origin', headers: { authorization: `Bearer ${seat.token}` } });
    },
    subscribe(seat, { signal, onSnapshot, onDisconnect }) {
      const abort = new AbortController();
      let retry = null, wake = null;
      const stop = () => { abort.abort(); clearTimeout(retry); wake?.(); signal?.removeEventListener('abort', stop); };
      signal?.addEventListener('abort', stop, { once: true });
      if (signal?.aborted) stop();
      void (async () => {
        while (!abort.signal.aborted) {
          let reader, failure;
          try {
            const response = await transport.events(seat, { signal: abort.signal });
            if (!response.ok || !response.body) throw new Error('Chess connection rejected');
            reader = response.body.getReader(); const decoder = new TextDecoder(); let pending = '';
            while (!abort.signal.aborted) {
              const { value, done } = await reader.read(); if (done) break;
              pending += decoder.decode(value, { stream: true });
              let end;
              while ((end = pending.indexOf('\n\n')) >= 0) {
                if (end > 131072) throw new Error('Chess event frame is too large');
                const frame = pending.slice(0, end); pending = pending.slice(end + 2);
                const data = frame.split('\n').find(line => line.startsWith('data: '));
                if (data && !abort.signal.aborted) onSnapshot(JSON.parse(data.slice(6)));
              }
              if (pending.length > 131072) throw new Error('Chess event frame is too large');
            }
          } catch (error) { failure = error; }
          finally { try { await reader?.cancel(); } catch { /* closed connection */ } reader?.releaseLock(); }
          if (abort.signal.aborted) break;
          onDisconnect(failure || new Error('Chess connection interrupted'));
          if (abort.signal.aborted) break;
          await new Promise(resolve => { wake = resolve; retry = setTimeout(resolve, 1000); });
          wake = null;
        }
      })();
      return stop;
    },
    inviteLink(token) {
      if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid invitation response');
      const link = new URL(location.href);
      link.search = '?view=games&experience=shadow-chess';
      if (new URL(location.href).searchParams.get('localPreview') === 'shadow-runner') link.searchParams.set('localPreview', 'shadow-runner');
      link.hash = `chess-invite=${token}`;
      return link.href;
    },
  };
  return transport;
}

export function readLocalChessInvite(location = window.location) {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return null;
  const value = new URLSearchParams(location.hash.slice(1)).get('chess-invite');
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}
