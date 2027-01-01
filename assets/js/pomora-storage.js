const PomoraStorage = {
  read(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },

  writePreference(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      return true;
    } catch {
      window.PomoraNotice?.show({
        message: "Preference could not be saved. Check that browser storage is available.",
        type: "error",
      });
      return false;
    }
  },
};
