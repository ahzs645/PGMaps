// A local build has no service, worker host or library routes.
export const portable = import.meta.env.VITE_MICHAEL_PORTABLE === 'true' || location.protocol === 'file:'
