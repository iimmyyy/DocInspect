// Compatibility entry points; all comparisons use the same document reconstruction/alignment.
import type {Clause,PageInfo} from '../../types';
import {compareLogical} from '../logical/align';
import {reconstructDocument} from '../logical/reconstruct';
import {sourcesFor} from '../logical/types';
export const arabicDigits=(s:string)=>s.replace(/[๐-๙]/g,c=>String(c.charCodeAt(0)-0xe50));
export function parseClauses(pages:PageInfo[]):Clause[]{const d=reconstructDocument(pages);return d.unitIds.map(id=>d.nodes[id]).filter(n=>n.kind==='clause').map(n=>{const refs=sourcesFor(d,[n.id]),id=n.canonicalIdentifier!;return{id,logicalId:n.id,sourceRefs:refs,parent:id.includes('.')?id.slice(0,id.lastIndexOf('.')):null,title:n.normalizedText.slice(0,140),content:n.normalizedText,pages:n.pages,confidence:n.confidence,boxes:refs.flatMap(r=>r.box?[r.box]:[])};});}
export const analyzeClauses=(a:PageInfo[],b:PageInfo[])=>compareLogical(a,b).findings;
