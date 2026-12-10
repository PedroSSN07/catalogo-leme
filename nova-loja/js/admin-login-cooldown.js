(() => {
  const key = "leme.admin.login.cooldown.v1";
  const empty = () => ({ failures: 0, round: 0, until: 0 });

  function create(storage, now = Date.now) {
    let memory = empty();

    function read() {
      if (!storage) return memory;
      try {
        const state = JSON.parse(storage.getItem(key));
        if (!state || !Number.isInteger(state.failures) || state.failures < 0 || state.failures > 2 ||
            !Number.isSafeInteger(state.round) || state.round < 0 || !Number.isFinite(state.until)) return empty();
        memory = state;
        return memory;
      } catch {
        storage = null;
        return memory;
      }
    }

    function write(state) {
      memory = state;
      if (!storage) return;
      try {
        storage.setItem(key, JSON.stringify(state));
      } catch {
        storage = null;
      }
    }

    function status() {
      const state = read();
      return {
        attemptsLeft: 3 - state.failures,
        waitSeconds: Math.max(0, Math.ceil((state.until - now()) / 1000))
      };
    }

    function recordFailure() {
      const state = read();
      const time = now();
      if (state.until > time) return status();
      if (state.failures === 2) {
        const round = state.round + 1;
        write({ failures: 0, round, until: time + round * 5000 });
      } else {
        write({ ...state, failures: state.failures + 1, until: 0 });
      }
      return status();
    }

    return { status, recordFailure, reset: () => write(empty()) };
  }

  window.AdminLoginCooldown = { create, key };
})();
