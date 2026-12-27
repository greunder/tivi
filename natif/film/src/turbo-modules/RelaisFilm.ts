import type {KeplerTurboModule} from '@amazon-devices/keplerscript-turbomodule-api';
import {TurboModuleRegistry} from '@amazon-devices/keplerscript-turbomodule-api';

export interface RelaisFilm extends KeplerTurboModule {
  /** The address on this device the page may read `url` at, or "". One "Name: value" on each line of `headers`. */
  open: (url: string, headers: string) => string;
  /** Ends the connection to the provider and forgets the film. */
  close: () => void;
  /** Connections, bytes and failures of the film being read, as JSON. */
  status: () => string;
}

/** Null without its library: films then come the slower way. */
export default TurboModuleRegistry.get<RelaisFilm>('RelaisFilm');
