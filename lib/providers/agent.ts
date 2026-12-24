import 'server-only';
import { version } from '../../package.json';

/** Transitous asks every app to send its name, version and a way to reach it. */
export const TRANSITOUS_AGENT = `Peregrine/${version} (+https://peregrine-trips.vercel.app)`;
