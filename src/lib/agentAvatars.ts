import avatarNadia from '../assets/images/agent_avatar_nadia_1798297940321.jpg';
import avatarFarhana from '../assets/images/agent_avatar_farhana_1798297940536.jpg';
import avatarRafiq from '../assets/images/agent_avatar_rafiq_1798297940817.jpg';
import avatarTanvir from '../assets/images/agent_avatar_tanvir_1798297940311.jpg';
import avatarMim from '../assets/images/agent_avatar_mim_1798297941939.jpg';

export interface AgentAvatarProfile {
  id: string;
  name: string;
  imageUrl: string;
  initial: string;
}

export const SUPPORT_AGENT_AVATARS: AgentAvatarProfile[] = [
  { id: 'nadia', name: 'Nadia', imageUrl: avatarNadia, initial: 'N' },
  { id: 'farhana', name: 'Farhana', imageUrl: avatarFarhana, initial: 'F' },
  { id: 'rafiq', name: 'Rafiq', imageUrl: avatarRafiq, initial: 'R' },
  { id: 'tanvir', name: 'Tanvir', imageUrl: avatarTanvir, initial: 'T' },
  { id: 'mim', name: 'Mim', imageUrl: avatarMim, initial: 'M' },
];

export function pickRandomAgentAvatars(count = 3): AgentAvatarProfile[] {
  const pool = [...SUPPORT_AGENT_AVATARS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length));
}

export function getAgentAvatarForSeed(seed: string): AgentAvatarProfile {
  if (!seed) return SUPPORT_AGENT_AVATARS[0];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return SUPPORT_AGENT_AVATARS[hash % SUPPORT_AGENT_AVATARS.length];
}
