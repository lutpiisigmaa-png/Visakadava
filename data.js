/* Database lokal v0.5. Data disimpan di browser perangkat ini. */
(function () {
  const config = window.KH_CONFIG;
  const initialState = { clients: [], parts: [], hotelBookings: [], documents: [] };

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function loadState() {
    try {
      const raw = localStorage.getItem(config.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.clients) && Array.isArray(parsed.parts)) {
          parsed.hotelBookings = Array.isArray(parsed.hotelBookings) ? parsed.hotelBookings : [];
          parsed.documents = Array.isArray(parsed.documents) ? parsed.documents : [];
          return parsed;
        }
      }
    } catch (error) {
      console.warn("Tidak bisa membaca database lokal:", error);
    }
    return clone(initialState);
  }

  const state = loadState();

  function save() {
    try {
      localStorage.setItem(config.storageKey, JSON.stringify(state));
      return true;
    } catch (error) {
      console.warn("Tidak bisa menyimpan database lokal:", error);
      return false;
    }
  }

  function reset() {
    state.clients = [];
    state.parts = [];
    state.hotelBookings = [];
    state.documents = [];
    save();
  }

  window.KH_DB = {
    state: state,
    save: save,
    reset: reset,
    getInitialState: function () { return clone(initialState); }
  };
  save();
})();
