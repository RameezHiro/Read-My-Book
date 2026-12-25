// Single source of truth for the product name (design.md §18 note 1).
// Internal storage keys (localStorage `readora-*`, Dexie DB `readora`) are
// intentionally NOT renamed — changing them would wipe existing users' data.
export const APP_NAME = 'Read My Book';
