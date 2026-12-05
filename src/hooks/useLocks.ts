'use client'

import { useState } from 'react'
import {
  useAccount,
  useChainId,
  usePublicClient,
  useReadContract,
  useReadContracts,
  useWriteContract,
} from 'wagmi'
import { erc20Abi, formatEther, parseEther } from 'viem'
import { mainnet, sepolia, arbitrum, arbitrumSepolia } from 'wagmi/chains'
import { contract, WXM_TOKEN } from '@/lib/contract'

type ChainId = typeof mainnet.id | typeof sepolia.id | typeof arbitrum.id | typeof arbitrumSepolia.id

export function useLocks() {
  const { address } = useAccount()
  const chainId = useChainId() as ChainId
  const publicClient = usePublicClient()
  const [amount, setAmount] = useState('')
  const wxmToken = WXM_TOKEN[chainId] as `0x${string}` | undefined

  // Contract-wide data
  const { data: totalLocked, isLoading: isLoadingTotal, refetch: refetchTotal } = useReadContract({
    ...contract,
    functionName: 'totalLocked',
  })

  const { data: unlockDelay, isLoading: isLoadingDelay } = useReadContract({
    ...contract,
    functionName: 'UNLOCK_DELAY',
  })

  const { data: tokenAddress, isLoading: isLoadingToken } = useReadContract({
    ...contract,
    functionName: 'token',
  })

  // User's WXM balance
  const { data: tokenBalance, isLoading: isLoadingBalance, refetch: refetchBalance } = useReadContract({
    address: wxmToken,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    query: {
      enabled: !!address && !!wxmToken,
      refetchInterval: 5000,
    },
  })

  // Number of locks the user has, then one getLock call per lock
  const { data: userLockCount, isLoading: isLoadingLockCount, refetch: refetchLockCount } = useReadContract({
    ...contract,
    functionName: 'getLockCount',
    args: address ? [address] : undefined,
    query: { enabled: !!address },
  })

  const lockCount = userLockCount ? Number(userLockCount) : 0
  const { data: lockResults, isLoading: isLoadingLocks, refetch: refetchLocks } = useReadContracts({
    contracts: Array.from({ length: lockCount }, (_, i) => ({
      ...contract,
      functionName: 'getLock' as const,
      args: [address!, BigInt(i)] as const,
    })),
    query: { enabled: !!address && lockCount > 0 },
  })

  // Keep each lock's on-chain id (its index), even if a read failed
  const userLocks = (lockResults ?? []).flatMap((r, id) => {
    if (r.status !== 'success') return []
    const [lockAmount, lockTime, unlockTime, withdrawn] = r.result as readonly [bigint, bigint, bigint, boolean]
    return [{
      id,
      amount: formatEther(lockAmount),
      lockTime: Number(lockTime) * 1000,
      unlockTime: Number(unlockTime) * 1000,
      isUnlocking: unlockTime > BigInt(0),
      withdrawn,
    }]
  })

  // Writes: each one waits for its receipt, then refreshes the reads
  const { writeContractAsync } = useWriteContract()
  const [isLocking, setIsLocking] = useState(false)
  const [isInitiatingUnlock, setIsInitiatingUnlock] = useState(false)
  const [isWithdrawing, setIsWithdrawing] = useState(false)

  const waitFor = async (hash: `0x${string}`) => {
    if (publicClient) await publicClient.waitForTransactionReceipt({ hash })
  }

  const refreshAll = async () => {
    await Promise.all([refetchTotal(), refetchBalance(), refetchLockCount()])
    await refetchLocks()
  }

  const handleLock = async () => {
    if (!amount || !address || !wxmToken || !publicClient) return
    setIsLocking(true)
    try {
      const value = parseEther(amount)
      // lock() pulls WXM from the wallet, so the contract needs an allowance first
      const allowance = await publicClient.readContract({
        address: wxmToken,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [address, contract.address],
      })
      if (allowance < value) {
        await waitFor(await writeContractAsync({
          address: wxmToken,
          abi: erc20Abi,
          functionName: 'approve',
          args: [contract.address, value],
        }))
      }
      await waitFor(await writeContractAsync({
        ...contract,
        functionName: 'lock',
        args: [value],
      }))
      setAmount('')
      await refreshAll()
    } catch (error) {
      console.error('Error locking tokens:', error)
    } finally {
      setIsLocking(false)
    }
  }

  const handleInitiateUnlock = async (lockId: number) => {
    setIsInitiatingUnlock(true)
    try {
      await waitFor(await writeContractAsync({
        ...contract,
        functionName: 'initiateUnlock',
        args: [BigInt(lockId)],
      }))
      await refreshAll()
    } catch (error) {
      console.error('Error initiating unlock:', error)
    } finally {
      setIsInitiatingUnlock(false)
    }
  }

  const handleWithdraw = async (lockId: number) => {
    setIsWithdrawing(true)
    try {
      await waitFor(await writeContractAsync({
        ...contract,
        functionName: 'withdraw',
        args: [BigInt(lockId)],
      }))
      await refreshAll()
    } catch (error) {
      console.error('Error withdrawing tokens:', error)
    } finally {
      setIsWithdrawing(false)
    }
  }

  return {
    amount,
    setAmount,
    totalLocked: totalLocked ? formatEther(totalLocked) : '0',
    unlockDelay: unlockDelay ? Number(unlockDelay) : 0,
    tokenAddress,
    tokenBalance: tokenBalance ? formatEther(tokenBalance) : '0',
    userLocks,
    isLoading: isLoadingTotal || isLoadingDelay || isLoadingToken || isLoadingLockCount || isLoadingBalance || isLoadingLocks,
    handleLock,
    handleInitiateUnlock,
    handleWithdraw,
    isLocking,
    isInitiatingUnlock,
    isWithdrawing,
  }
}
