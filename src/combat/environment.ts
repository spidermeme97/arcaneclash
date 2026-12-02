// Reazioni con l'ambiente: elemento × stato del terreno (bruciato o no). Regola pura.
//   gelo su terreno bruciato   = vapore (spegne la bruciatura, nuvola bianca)
//   fulmine su terreno bruciato = scarica a terra (piccolo danno ad area intorno al punto)
//   fuoco su terreno intatto    = l'erba prende fuoco (bruciatura più larga, foglie e braci)
import { ENV_SCORCH_MIN } from './rules';

export type GroundElement = 'fire' | 'frost' | 'lightning';
export type GroundReaction = 'none' | 'steam' | 'conduct' | 'kindle';

export function groundReaction(element: GroundElement, scorch: number, nearGround: boolean): GroundReaction {
  if (!nearGround) return 'none';
  const burnt = scorch >= ENV_SCORCH_MIN;
  if (element === 'frost') return burnt ? 'steam' : 'none';
  if (element === 'lightning') return burnt ? 'conduct' : 'none';
  return burnt ? 'none' : 'kindle';
}
