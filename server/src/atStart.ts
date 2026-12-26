import {takePrepared} from './swap';

/** Restored data moves in here. Import this before the database, because everything that is open stays the old one. */
export const restored = takePrepared();
