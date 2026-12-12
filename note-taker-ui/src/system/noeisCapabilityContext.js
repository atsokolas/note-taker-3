import { createContext, useContext, useEffect } from 'react';
import {
  createConnectorCommands,
  createConnectorRuntimeSnapshot,
  resolveCapabilityAvailability
} from './noeisCapabilityModel';

const INITIAL_SNAPSHOT = createConnectorRuntimeSnapshot({ loading: true });

export const DEFAULT_NOEIS_CAPABILITY_VALUE = Object.freeze({
  provided: false,
  loading: true,
  error: '',
  connections: [],
  connectors: INITIAL_SNAPSHOT,
  commands: createConnectorCommands(INITIAL_SNAPSHOT),
  refresh: async () => {},
  resolveCapability: capabilityId => resolveCapabilityAvailability(capabilityId, INITIAL_SNAPSHOT)
});

export const NoeisCapabilityContext = createContext(DEFAULT_NOEIS_CAPABILITY_VALUE);

// Only the palette, Connections and inventory display live import status.
export const useNoeisCapabilities = (visible = true) => {
  const model = useContext(NoeisCapabilityContext);
  const { provided, refresh } = model;
  useEffect(() => {
    if (visible && provided) refresh({ force: false });
  }, [visible, provided, refresh]);
  return model;
};

export default NoeisCapabilityContext;
