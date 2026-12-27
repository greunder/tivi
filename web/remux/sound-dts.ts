/** Loaded for the first film with DTS sound. */
import {registerDtsDecoder} from '@mediabunny/dts';
import {followDecoder, sharedSound} from './decoder';
import {dtsCore} from './dts-core';

followDecoder(sharedSound(), dtsCore);
registerDtsDecoder();
