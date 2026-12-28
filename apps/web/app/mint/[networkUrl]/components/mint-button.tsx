'use client';

import { showMintErrorToast, showMintSuccessToast } from '@/components/mint-result-toast';
import { Button } from '@/components/ui/button';
import { standardERC721AbiMap } from '@/config/abi-map';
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
}: MintButtonProps) {
  const { walletProvider } = useWeb3ModalProvider(); // Web3Modalによるウォレット接続情報を取得
  const { switchNetwork } = useSwitchNetwork(); // ネットワーク切り替え用のフックを取得
  const web3Modal = useWeb3Modal(); // Web3Modalインスタンスを取得
  const isWalletAvailable = useWalletAvailable();
  const [isNetworkSwitching, setIsNetworkSwitching] = useState(false); // ネットワーク切り替え中かどうかを示すフラグ
  const [initialMintAttempted, setInitialMintAttempted] = useState(false); // 初回ミント試行フラグ
  const networkSwitchAbortRef = useRef<AbortController | null>(null);
  const network = networkConfig.find(
    (net) => net.networkName.toLowerCase().replace(/ /g, '-') === networkName
  );
  const contractAddress = network?.mintCollectionAddress; // コントラクトアドレスを取得
  const contractModule = standardERC721AbiMap[networkId]; // コントラクトabiを取得

  const handleMint = useCallback(async () => {
    if (!isWalletAvailable) {
      return;
    }

    if (!walletProvider) {
      console.error('No wallet provider found');
      // ウォレット接続がない場合、web3Modalを開いて接続を促す
      await web3Modal.open();
      setInitialMintAttempted(true);
      return;
    }

    if (initialMintAttempted) {
      setInitialMintAttempted(false);
    }

    setIsMinting(true);

    try {
      // 現在のネットワーク確認・切り替えを共通の期限/Abort 管理下で行う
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

      // ミントに必要な情報を取得
      const signer = await provider.getSigner();

      if (!contractModule || !contractAddress) {
        console.error('No ABI or contract address found for the specified network');
        setIsMinting(false);
        return;
      }

      // ミントを実行
      const contract = new ethers.Contract(contractAddress, contractModule.abi, signer);
      const tx = await contract.mint(quantity);
      console.log('Minted NFT:', tx);
      await tx.wait();
      await updateTotalSupply(); // Total Supplyを更新
      showMintSuccessToast(); // 成功時のトースト
      onMintSuccess();
    } catch (error) {
      if (error instanceof WalletNetworkAbortError) {
        return;
      }
      console.error('Minting failed:', error);
      showMintErrorToast(); // 失敗時のトースト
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

  // ウォレット接続後に自動的にミントフローを実行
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
      : isMinting
      ? 'Minting...'
      : 'Mint';

  return (
    <Button
      onClick={handleMint}
      disabled={
        isLoading ||
        isSoldOut ||
        !contractAddress ||
        !contractModule ||
        !isWalletAvailable
      }
      className="w-[400px] lg:w-[500px]"
      size={'lg'}
    >
      {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {buttonLabel}
    </Button>
  );
}
