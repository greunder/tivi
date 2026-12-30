import type {KeplerTurboModule} from '@amazon-devices/keplerscript-turbomodule-api';
import {TurboModuleRegistry} from '@amazon-devices/keplerscript-turbomodule-api';

export interface ServeurCle extends KeplerTurboModule {
  /** Opens the port on this address of the stick; every request is given to `onRequest` as JSON. "" when open, else why not. */
  start: (
    address: string,
    port: number,
    onRequest: (request: string) => void,
  ) => string;
  /** Answers the request `id`. */
  reply: (id: number, status: number, type: string, body: string) => void;
  stop: () => void;
  /** The stick's own addresses on the home network, separated by commas. */
  addresses: () => string;
  /** Memory of this process and life of the server, as JSON. */
  status: () => string;
}

/** Null without its library: the gateway of a computer stays then. */
export default TurboModuleRegistry.get<ServeurCle>('ServeurCle');
