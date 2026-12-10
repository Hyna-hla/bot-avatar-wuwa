import '@bot-avatar/core/rin';

interface RinTextures {
  back: string;
  hair: string;
  eyes: string;
  flat: string;
  face: string;
}
const T = (window as unknown as { RIN_FRONT: RinTextures }).RIN_FRONT;

/** Props that make <BotAvatar> show the built-in Rin. */
export const rinProps = {
  rig: 'rin',
  src: T.face,
  eyes: T.eyes,
  hair: T.hair,
  back: T.back,
  fallback: T.flat,
} as const;
