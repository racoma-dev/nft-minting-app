'use client';

import { showMintErrorToast, showMintSuccessToast } from '@/components/mint-result-toast';
import { Button } from '@/components/ui/button';
import { gaslessERC721AbiMap } from '@/config/abi-map';
import { networkConfig } from '@/config/network-config';
import {
  useSwitchNetwork,
  useWalletAvailable,
  useWeb3Modal,
  useWeb3ModalAccount,
  useWeb3ModalProvider,
} from '@/context/web3modal';
import {
  GASLESS_UNAVAILABLE_MESSAGE,
  isUncertainMintResultStatus,
} from '@/lib/gasless-mint-result';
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
  const { address } = useWeb3ModalAccount();
  const [isNetworkSwitching, setIsNetworkSwitching] = useState(false);
  const [initialMintAttempted, setInitialMintAttempted] = useState(false);
  const [pendingTransaction, setPendingTransaction] = useState<{
    hash: string;
    explorerUrl?: string;
  } | null>(null);
  const [submissionUncertain, setSubmissionUncertain] = useState(false);
  const networkSwitchAbortRef = useRef<AbortController | null>(null);
  const network = networkConfig.find(
    (net) => net.networkName.toLowerCase().replace(/ /g, '-') === networkName
  );
  const contractAddress = network?.gaslessMintCollectionAddress;

  const handleMint = useCallback(async () => {
    if (!isWalletAvailable) {
      return;
    }

    if (!walletProvider || !address) {
      console.error('No wallet provider or address found');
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

      if (!network || !contractAddress) {
        throw new Error('Network configuration or contract address not found');
      }

      const contractModule = gaslessERC721AbiMap[network.networkId];
      if (!contractModule) {
        throw new Error('Contract ABI not found');
      }
      const contract = new ethers.Contract(contractAddress, contractModule.abi, provider);
      const remainingMintAmountForUser = await contract.remainingMintAmount(address);

      if (remainingMintAmountForUser === 0 || remainingMintAmountForUser < quantity) {
        throw new Error('Not enough mints available');
      }

      const response = await fetch('/api/get-mint-params', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          address,
          quantity,
          networkId: network.networkId,
        }),
      });

      if (response.status === 503) {
        showMintErrorToast(GASLESS_UNAVAILABLE_MESSAGE);
        return;
      }

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(errorData?.message || 'Failed to get minting parameters');
      }

      const { nonce, expiry, messageToSign } = await response.json();

      const signature = await signer.signMessage(ethers.getBytes(messageToSign));

      let mintResponse: Response;
      try {
        mintResponse = await fetch('/api/mint', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            address,
            quantity,
            nonce,
            expiry,
            signature,
            networkId: network.networkId,
            contractAddress,
          }),
        });
      } catch (error) {
        console.error('Mint request result is unknown:', error);
        setSubmissionUncertain(true);
        return;
      }

      if (mintResponse.status === 202) {
        let pendingResult: { transactionHash?: string } | null = null;
        try {
          pendingResult = await mintResponse.json();
        } catch {
          setSubmissionUncertain(true);
          return;
        }
        if (!pendingResult?.transactionHash) {
          setSubmissionUncertain(true);
          return;
        }
        setPendingTransaction({
          hash: pendingResult.transactionHash,
          explorerUrl: network.explorerUrl,
        });
        return;
      }

      const unavailableBody = mintResponse.status === 503
        ? await mintResponse.json().catch(() => null)
        : undefined;
      if (isUncertainMintResultStatus(mintResponse.status, unavailableBody)) {
        setSubmissionUncertain(true);
        return;
      }

      if (mintResponse.status === 503) {
        showMintErrorToast(GASLESS_UNAVAILABLE_MESSAGE);
        return;
      }

      if (!mintResponse.ok) {
        const errorData = await mintResponse.json().catch(() => null);
        throw new Error(errorData?.message || 'Minting failed');
      }

      let result: unknown;
      try {
        result = await mintResponse.json();
      } catch {
        setSubmissionUncertain(true);
        return;
      }
      console.log('Gasless Minted NFT:', result);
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
    address,
    web3Modal,
    networkId,
    quantity,
    switchNetwork,
    updateTotalSupply,
    setCurrentNetworkId,
    setIsMinting,
    initialMintAttempted,
    contractAddress,
    isWalletAvailable,
    onMintSuccess,
    network,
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
  const buttonLabel = !contractAddress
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
    isLoading || isSoldOut || !contractAddress || !isWalletAvailable || remainingMintAmount === 0;

  if (submissionUncertain) {
    const explorerAddressUrl =
      network?.explorerUrl && address
        ? `${network.explorerUrl.replace(/\/$/, '')}/address/${address}`
        : null;

    return (
      <div className="flex flex-col items-center gap-3 w-[400px] lg:w-[500px]">
        <p className="text-sm text-muted-foreground text-center">
          Your mint request may have been submitted, but the result could not be confirmed because
          the connection was interrupted. Check the transaction on the explorer before taking any
          further action.
        </p>
        {explorerAddressUrl && (
          <Button asChild className="w-full" size={'lg'}>
            <a href={explorerAddressUrl} target="_blank" rel="noopener noreferrer">
              Check on Explorer
            </a>
          </Button>
        )}
      </div>
    );
  }

  if (pendingTransaction) {
    const explorerTxUrl = pendingTransaction.explorerUrl
      ? `${pendingTransaction.explorerUrl.replace(/\/$/, '')}/tx/${pendingTransaction.hash}`
      : null;

    return (
      <div className="flex flex-col items-center gap-2 w-[400px] lg:w-[500px]">
        {explorerTxUrl ? (
          <Button asChild className="w-full" size={'lg'}>
            <a href={explorerTxUrl} target="_blank" rel="noopener noreferrer">
              View Pending Transaction
            </a>
          </Button>
        ) : (
          <Button disabled className="w-full" size={'lg'}>
            Transaction Pending
          </Button>
        )}
        <p className="text-xs text-muted-foreground break-all text-center">
          Transaction Hash: {pendingTransaction.hash}
        </p>
      </div>
    );
  }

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
