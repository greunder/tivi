/** Loaded for the first film with Dolby TrueHD sound. */
import {registerTrueHdDecoder} from '@mediabunny/truehd';
import {followDecoder, sharedSound} from './decoder';

followDecoder(sharedSound());
registerTrueHdDecoder();
