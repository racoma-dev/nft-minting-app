'use client';

import { showMintErrorToast, showMintSuccessToast } from '@/components/mint-result-toast';
import { Button } from '@/components/ui/button';
import { soulboundERC721AbiMap } from '@/config/abi-map';
import { networkConfig } from '@/config/network-config';
import {
  useSwitchNetwork,
  useWalletAvailable,
  useWeb3Modal,
  useWeb3ModalProvider,
} from '@/context/web3modal';
import {
  WalletNetworkAbortError,
  switchNetworkAndWait,
} from '@/lib/wallet-network';
import { ethers } from 'ethers';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface MintButtonProps {
  networkName: string;
  networkId: string;
  quantity: number;
  isMinting: boolean;
  setIsMinting: (isMinting: boolean) => void;
  isSoldOut: boolean;
  currentNetworkId: string | null;
  setCurrentNetworkId: (networkId: string) => void;
  updateTotalSupply: () => Promise<void>;
  onMintSuccess: () => void;
  remainingMintAmount: number | null;
}

export default function MintButton({
  networkName,
  networkId,
  quantity,
  isMinting,
  setIsMinting,
  isSoldOut,
  setCurrentNetworkId,
  updateTotalSupply,
  onMintSuccess,
  remainingMintAmount,
}: MintButtonProps) {
  const { walletProvider } = useWeb3ModalProvider();
  const { switchNetwork } = useSwitchNetwork();
  const web3Modal = useWeb3Modal();
  const isWalletAvailable = useWalletAvailable();
  const [isNetworkSwitching, setIsNetworkSwitching] = useState(false);
  const [initialMintAttempted, setInitialMintAttempted] = useState(false);
  const networkSwitchAbortRef = useRef<AbortController | null>(null);
  const network = networkConfig.find(
    (net) => net.networkName.toLowerCase().replace(/ /g, '-') === networkName
  );
  const contractAddress = network?.soulboundCollectionAddress;
  const contractModule = soulboundERC721AbiMap[networkId];

  const handleMint = useCallback(async () => {
    if (!isWalletAvailable) {
      return;
    }

    if (!walletProvider) {
      console.error('No wallet provider found');
      await web3Modal.open();
      setInitialMintAttempted(true);
      return;
    }

    if (initialMintAttempted) {
      setInitialMintAttempted(false);
    }

    setIsMinting(true);

    try {
      setIsNetworkSwitching(true);
      networkSwitchAbortRef.current?.abort();
      const controller = new AbortController();
      networkSwitchAbortRef.current = controller;

      const switched = await switchNetworkAndWait({
        targetChainId: networkId,
        switchNetwork: () => switchNetwork(Number.parseInt(networkId, 10)),
        getCurrentChainId: async () =>
          (await new ethers.BrowserProvider(walletProvider).getNetwork()).chainId,
        signal: controller.signal,
      });

      const provider = new ethers.BrowserProvider(walletProvider);
      if (switched) {
        console.log(`Switched network to ${networkId}`);
        setCurrentNetworkId(networkId);
      }
      setIsNetworkSwitching(false);

      const signer = await provider.getSigner();

      if (!contractModule || !contractAddress) {
        console.error('No ABI or contract address found for the specified network');
        setIsMinting(false);
        return;
      }

      const contract = new ethers.Contract(contractAddress, contractModule.abi, signer);
      const tx = await contract.mint(quantity);
      console.log('Minted NFT:', tx);
      await tx.wait();
      await updateTotalSupply();
      showMintSuccessToast();
      onMintSuccess();
    } catch (error) {
      if (error instanceof WalletNetworkAbortError) {
        return;
      }
      console.error('Minting failed:', error);
      showMintErrorToast();
    } finally {
      setIsMinting(false);
      setIsNetworkSwitching(false);
    }
  }, [
    walletProvider,
    web3Modal,
    networkId,
    quantity,
    switchNetwork,
    updateTotalSupply,
    setCurrentNetworkId,
    setIsMinting,
    initialMintAttempted,
    contractAddress,
    contractModule,
    isWalletAvailable,
    onMintSuccess,
  ]);

  useEffect(() => {
    if (walletProvider && initialMintAttempted) {
      handleMint();
    }
  }, [walletProvider, handleMint, initialMintAttempted]);

  useEffect(() => {
    return () => {
      networkSwitchAbortRef.current?.abort();
    };
  }, []);

  const isLoading = isMinting || isNetworkSwitching;
  const buttonLabel =
    !contractAddress || !contractModule
      ? 'Not Available'
      : !isWalletAvailable
      ? 'Wallet Unavailable'
      : isSoldOut
      ? 'Sold Out'
      : remainingMintAmount === 0
      ? 'No More Mints Available'
      : isMinting
      ? 'Minting...'
      : 'Mint';

  const isDisabled =
    isLoading ||
    isSoldOut ||
    !contractAddress ||
    !isWalletAvailable ||
    remainingMintAmount === 0;

  return (
    <Button
      onClick={handleMint}
      disabled={isDisabled}
      className="w-[400px] lg:w-[500px]"
      size={'lg'}
    >
      {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {buttonLabel}
    </Button>
  );
}
