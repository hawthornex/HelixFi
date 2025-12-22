import { getDefaultConfig } from '@rainbow-me/rainbowkit';
import { sepolia } from 'wagmi/chains';

export const config = getDefaultConfig({
  appName: 'HelixFi Staking',
  projectId: 'helixfi-relayer-demo', // Replace with your WalletConnect project ID
  chains: [sepolia],
  ssr: false,
});
