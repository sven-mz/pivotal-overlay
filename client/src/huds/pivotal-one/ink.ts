import type {CSSProperties} from 'react';
import {sideColors} from './mint';

/** Side color with its darker tones for mint, and the place in line for parts that appear one after the other. */
export const ink=(color?:string,i=0)=>({'--i':i,...(color&&{'--ink':color,...sideColors(color)})} as CSSProperties);
