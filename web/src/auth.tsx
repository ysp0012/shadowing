import { createContext, useContext } from 'react';
import type { Me } from './api';

export const MeContext = createContext<{ me: Me; refresh: () => void } | null>(null);
export const useMe = () => useContext(MeContext)!;
