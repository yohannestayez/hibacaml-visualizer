import { useSpring } from '@react-spring/three'
import { useThree } from '@react-three/fiber'
import { useReducedMotion } from 'motion/react'

export function useBlockGlow(amount: number) {
  const invalidate = useThree((state) => state.invalidate)
  const reducedMotion = useReducedMotion()
  return useSpring({
    emissiveIntensity: amount,
    immediate: reducedMotion === true,
    config: { tension: 270, friction: 26 },
    onChange: () => invalidate(),
  }).emissiveIntensity
}
