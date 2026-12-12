import { Box, GitFork, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { workspaceStore } from '@/store/use-workspace'

export type Side = 'left' | 'right'
function closePanel(side: Side) {
  workspaceStore
    .getState()
    .setPanelOpen(side === 'left' ? 'leftOpen' : 'rightOpen', false)
  document.getElementById(`toggle-${side}-panel`)?.focus()
}

export function PanelShell({
  side,
  open,
  title,
  children,
}: {
  side: Side
  open: boolean
  title: string
  children: ReactNode
}) {
  const reducedMotion = useReducedMotion()
  const Icon = side === 'left' ? GitFork : Box
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.aside
          id={`${side}-panel`}
          className={`side-panel side-panel-${side}`}
          aria-label={title}
          initial={{
            opacity: 0,
            x: reducedMotion ? 0 : side === 'left' ? -14 : 14,
          }}
          animate={{ opacity: 1, x: 0 }}
          exit={{
            opacity: 0,
            x: reducedMotion ? 0 : side === 'left' ? -14 : 14,
          }}
          transition={{ duration: reducedMotion ? 0 : 0.22 }}
        >
          <div className="panel-heading">
            <Icon size={15} strokeWidth={1.6} aria-hidden="true" />
            <h2>{title}</h2>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={`Close ${title.toLowerCase()}`}
              onClick={() => closePanel(side)}
            >
              <X />
            </Button>
          </div>
          {children}
        </motion.aside>
      )}
    </AnimatePresence>
  )
}
