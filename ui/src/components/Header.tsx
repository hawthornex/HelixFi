import { ConnectButton } from '@rainbow-me/rainbowkit';
import '../styles/Header.css';

export function Header() {
  return (
    <header className="header">
      <div className="header-container">
        <div className="header-left">
          <div className="brand-mark">HF</div>
          <div>
            <p className="header-kicker">HelixFi</p>
            <h1 className="header-title">Encrypted ETH Staking</h1>
            <p className="header-subtitle">Lock ETH privately, unlock with verifiable on-chain decryption.</p>
          </div>
        </div>
        <ConnectButton />
      </div>
    </header>
  );
}
