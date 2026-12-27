"use client"

// Adapted from Cult UI's globe (https://www.cult-ui.com/docs/components/globe).
// Takes its markers as props and can change them while it keeps turning.
import * as React from "react"
import createGlobe from "cobe"

import { cn } from "@/lib/utils"

export type GlobeMarker = {
  id: string
  location: [number, number]
  size: number
  /** Red, green and blue from 0 to 1. Orange when left out. */
  color?: [number, number, number]
  label?: string
}

const theta = 0.35
const phiOf = (longitude: number) =>
  Math.PI - ((longitude * Math.PI) / 180 - Math.PI / 2)

function anchorLabelStyle(id: string): React.CSSProperties {
  return {
    position: "absolute",
    bottom: "anchor(top)",
    left: "anchor(center)",
    opacity: `var(--cobe-visible-${id}, 0)`,
    positionAnchor: `--cobe-${id}`,
    transform: "translateX(-50%)",
    transition: "opacity 0.3s ease",
  } as React.CSSProperties
}

export function Globe({
  markers,
  longitude = 0,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  markers: GlobeMarker[]
  longitude?: number
}) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const drag = React.useRef<{ x: number; y: number } | null>(null)
  const offset = React.useRef({ phi: 0, theta: 0 })
  const turned = React.useRef(0)
  const latest = React.useRef(markers)
  React.useEffect(() => {
    latest.current = markers
  }, [markers])

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const size = canvas.offsetWidth
    const still = window.matchMedia("(prefers-reduced-motion: reduce)")
    const globe = createGlobe(canvas, {
      devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      width: size,
      height: size,
      phi: phiOf(longitude),
      theta,
      dark: 0,
      diffuse: 1.5,
      mapSamples: 16_000,
      mapBrightness: 10,
      baseColor: [1, 1, 1],
      markerColor: [0.96, 0.29, 0],
      glowColor: [0.94, 0.94, 0.94],
      markerElevation: 0.01,
      scale: 1.1,
      markers: latest.current,
    })

    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      // One full turn every 40 seconds.
      if (!drag.current && !still.matches)
        turned.current += ((now - last) / 40_000) * Math.PI * 2
      last = now
      globe.update({
        phi: phiOf(longitude) + turned.current + offset.current.phi,
        theta: theta + offset.current.theta,
        markers: latest.current,
      })
      frame = requestAnimationFrame(tick)
    }
    // Only draw while the globe is on screen.
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame)
      if (entry.isIntersecting) {
        last = performance.now()
        frame = requestAnimationFrame(tick)
      }
    })
    observer.observe(canvas)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      globe.destroy()
    }
  }, [longitude])

  return (
    <div
      data-slot="globe"
      className={cn("relative mx-auto aspect-square w-full", className)}
      {...props}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        className="size-full cursor-grab touch-pan-y active:cursor-grabbing"
        style={{ contain: "layout paint size" }}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          offset.current.phi += (e.clientX - drag.current.x) / 200
          offset.current.theta = Math.max(
            -0.6,
            Math.min(0.6, offset.current.theta + (e.clientY - drag.current.y) / 400)
          )
          drag.current = { x: e.clientX, y: e.clientY }
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
      />
      {markers.map(
        (m) =>
          m.label && (
            <div
              key={m.id}
              style={anchorLabelStyle(m.id)}
              className="pointer-events-none mb-1 rounded-md border bg-background px-2 py-1 text-xs font-medium whitespace-nowrap shadow-sm"
            >
              {m.label}
            </div>
          )
      )}
    </div>
  )
}
