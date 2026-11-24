export interface InjectionPattern {
  id: string;
  triggerDescription: string;
  dependencies: string[];
  codeContext: string;
  rules: [string, string, string];
  maxTokenEstimate: number;
  incompatibleWith: string[];
}

export const PATTERN_DATA: InjectionPattern[] = [
  {
    "id": "supabase-react-auth-context",
    "triggerDescription": "Inject this pattern when the site has accounts (admin panel, client panel): how pages read the signed-in user and the roles from the accounts module that Wyrd installs.",
    "dependencies": [
      "@supabase/supabase-js"
    ],
    "codeContext": "// The accounts module is installed by Wyrd under src/modules/accounts/ — NEVER write, copy or edit those files.\n// Wyrd also wires <AuthProvider>, /login and /reset-password in src/App.tsx.\n// To read the session or the roles in a page or component:\nimport { useAuth } from '@/modules/accounts/AuthContext';\n\nexport function AccountBadge() {\n  const { session, hasRole, signOut } = useAuth();\n  if (!session) return null; // inside a guarded panel this never happens\n  return (\n    <div className=\"flex items-center gap-3 text-sm\">\n      <span>{session.user.email}</span>\n      {hasRole('admin') && <span>Admin</span>}\n      <button onClick={signOut}>Cerrar sesión</button>\n    </div>\n  );\n}\n// useAuth(): { session, roles: string[], loading, hasRole(role), signIn(email, password), signOut() }\n// Link to the sign-in page with <Link to=\"/login\">Iniciar sesión</Link>.",
    "rules": [
      "Wyrd installs src/modules/accounts/* (AuthProvider, RequireAuth, RequireRole, LoginForm, /login, /reset-password) and wires them in src/App.tsx. NEVER create an AuthContext, a login form, a role guard or src/contexts/AuthContext.tsx yourself; import useAuth from '@/modules/accounts/AuthContext'.",
      "Roles come ONLY from the user_roles table through useAuth() — never from user_metadata, localStorage or anything the browser sets. Hiding UI by role is cosmetic; the database policies with has_role() are the real lock.",
      "Sessions exist only on the PUBLISHED site: in the editor preview useAuth() has no session, so every page must still render (never a blank screen)."
    ],
    "maxTokenEstimate": 420,
    "incompatibleWith": []
  },
  {
    "id": "shopify-storefront-cart-flow",
    "triggerDescription": "Inject this pattern when building a headless e-commerce storefront that requires fetching products and managing a persistent shopping cart via the Shopify Storefront GraphQL API.",
    "dependencies": [
      "react",
      "@tanstack/react-query"
    ],
    "codeContext": "import { createContext, useContext, useState, useEffect, ReactNode } from 'react';\nimport { useQuery } from '@tanstack/react-query';\n\nexport interface Product { id: string; title: string; price: number; }\ninterface CartItem { product: Product; quantity: number; lineId?: string; }\n\nconst STORE_URL = `https://${import.meta.env.VITE_SHOPIFY_DOMAIN}/api/2024-01/graphql.json`;\n\nasync function shopifyFetch<T>(query: string, variables = {}): Promise<T> {\n  const res = await fetch(STORE_URL, {\n    method: 'POST',\n    headers: {\n      'Content-Type': 'application/json',\n      'X-Shopify-Storefront-Access-Token': import.meta.env.VITE_SHOPIFY_TOKEN\n    },\n    body: JSON.stringify({ query, variables }),\n  });\n  if (!res.ok) throw new Error('Shopify API Error');\n  return (await res.json()).data;\n}\n\nexport function useProducts() {\n  return useQuery({\n    queryKey: ['products'],\n    queryFn: async () => {\n      const data = await shopifyFetch<any>(`query { products(first: 50) { edges { node { id title } } } }`);\n      return data.products.edges.map((e: any) => e.node as Product);\n    },\n    staleTime: 300000,\n  });\n}\n\ninterface CartContextType {\n  items: CartItem[];\n  addItem: (p: Product) => Promise<void>;\n  cartId: string | null;\n}\nconst CartContext = createContext<CartContextType | undefined>(undefined);\n\nexport function CartProvider({ children }: { children: ReactNode }) {\n  const [items, setItems] = useState<CartItem[]>([]);\n  const [cartId, setCartId] = useState<string | null>(localStorage.getItem('cartId'));\n\n  useEffect(() => {\n    cartId ? localStorage.setItem('cartId', cartId) : localStorage.removeItem('cartId');\n  }, [cartId]);\n\n  const addItem = async (product: Product) => {\n    if (!cartId) {\n      const res = await shopifyFetch<any>(`mutation { cartCreate { cart { id } } }`);\n      setCartId(res.cartCreate.cart.id);\n    }\n    setItems(prev => [...prev, { product, quantity: 1 }]);\n  };\n\n  return <CartContext.Provider value={{ items, addItem, cartId }}>{children}</CartContext.Provider>;\n}\n\nexport const useCart = () => {\n  const ctx = useContext(CartContext);\n  if (!ctx) throw new Error('useCart must be used within a CartProvider');\n  return ctx;\n};",
    "rules": [
      "Wrap context access inside a custom hook (useCart) and immediately throw an error if the context is undefined to guarantee type safety and prevent usage outside the Provider.",
      "Synchronize the cart ID state with localStorage inside a useEffect hook to persist the active e-commerce session across browser reloads.",
      "Fetch storefront products using the useQuery hook from @tanstack/react-query with a defined staleTime to cache GraphQL responses and minimize redundant network requests."
    ],
    "maxTokenEstimate": 450,
    "incompatibleWith": [
      "woocommerce-cart-sync",
      "stripe-direct-checkout"
    ]
  },
  {
    "id": "react-spa-provider-routing",
    "triggerDescription": "When setting up the root architecture of a React Single Page Application requiring global query state, UI provider wrapping, and client-side routing.",
    "dependencies": [
      "react",
      "react-dom",
      "react-router-dom",
      "@tanstack/react-query"
    ],
    "codeContext": "import { createRoot } from 'react-dom/client';\nimport { QueryClient, QueryClientProvider } from '@tanstack/react-query';\nimport { BrowserRouter, Routes, Route } from 'react-router-dom';\n\nconst queryClient = new QueryClient({\n  defaultOptions: {\n    queries: {\n      staleTime: 1000 * 60 * 5,\n      retry: 1,\n      refetchOnWindowFocus: false,\n    },\n  },\n});\n\nconst AppUIProvider = ({ children }: { children: React.ReactNode }) => <>{children}</>;\nconst DefaultRoute = () => <div>Default</div>;\nconst CatchAllRoute = () => <div>Not Found</div>;\n\nconst App = () => (\n  <QueryClientProvider client={queryClient}>\n    <AppUIProvider>\n      <BrowserRouter>\n        <Routes>\n          <Route path=\"/\" element={<DefaultRoute />} />\n          <Route path=\"*\" element={<CatchAllRoute />} />\n        </Routes>\n      </BrowserRouter>\n    </AppUIProvider>\n  </QueryClientProvider>\n);\n\nconst rootElement = document.getElementById('root');\nif (rootElement) {\n  createRoot(rootElement).render(<App />);\n}",
    "rules": [
      "Instantiate the QueryClient instance strictly outside of the React component tree to prevent recreation of the client on every re-render.",
      "Wrap the BrowserRouter component strictly inside global state providers (like QueryClientProvider) so that routed components can consume global contexts.",
      "Define the catch-all wildcard route (path=\"*\") strictly as the final child of the Routes component to safely handle unmatched URLs."
    ],
    "maxTokenEstimate": 180,
    "incompatibleWith": [
      "nextjs-app-router",
      "remix-file-routing"
    ]
  },
  {
    "id": "secure-ai-sse-stream",
    "triggerDescription": "When building a React hook to securely call an AI backend service and consume a Server-Sent Events (SSE) stream for real-time text generation.",
    "dependencies": [
      "react",
      "@supabase/supabase-js"
    ],
    "codeContext": "import { useState } from 'react';\nimport { SupabaseClient } from '@supabase/supabase-js';\n\ntype Role = 'user' | 'assistant';\ntype Message = { role: Role; content: string };\n\nexport const useSecureAiStream = (supabase: SupabaseClient, endpointUrl: string) => {\n  const [messages, setMessages] = useState<Message[]>([]);\n  const [streamingContent, setStreamingContent] = useState('');\n\n  const sendMessage = async (userContent: string) => {\n    setMessages((prev) => [...prev, { role: 'user', content: userContent }]);\n    setStreamingContent('');\n\n    const { data: sessionData } = await supabase.auth.getSession();\n    const token = sessionData.session?.access_token || '';\n\n    const response = await fetch(endpointUrl, {\n      method: 'POST',\n      headers: {\n        'Content-Type': 'application/json',\n        'Authorization': `Bearer ${token}`,\n      },\n      body: JSON.stringify({ content: userContent }),\n    });\n\n    if (!response.body) throw new Error('No response body');\n\n    const reader = response.body.getReader();\n    const decoder = new TextDecoder();\n    let accumulated = '';\n\n    while (true) {\n      const { done, value } = await reader.read();\n      if (done) break;\n\n      const chunk = decoder.decode(value, { stream: true });\n      const lines = chunk.split('\\n');\n\n      for (const line of lines) {\n        if (line.startsWith('data: ') && !line.includes('[DONE]')) {\n          try {\n            const parsed = JSON.parse(line.slice(6));\n            const textChunk = parsed.content || '';\n            accumulated += textChunk;\n            setStreamingContent(accumulated);\n          } catch (e) {\n            // Ignore partial JSON chunks until complete\n          }\n        }\n      }\n    }\n\n    setMessages((prev) => [...prev, { role: 'assistant', content: accumulated }]);\n    setStreamingContent('');\n  };\n\n  return { messages, streamingContent, sendMessage };\n};",
    "rules": [
      "Retrieve the session access token using supabase.auth.getSession() immediately prior to the fetch call to prevent authenticating with expired credentials.",
      "Attach the retrieved access token to the fetch request using the 'Authorization: Bearer' header pattern to securely identify the client to the backend.",
      "Process the response.body.getReader() stream chunk-by-chunk using a TextDecoder instantiated with { stream: true } to correctly assemble multi-byte characters across network payloads."
    ],
    "maxTokenEstimate": 380,
    "incompatibleWith": [
      "apollo-graphql-client",
      "swr-data-fetching"
    ]
  },
  {
    "id": "supabase-pgvector-rag-storage",
    "triggerDescription": "Inject this pattern when building a RAG system that requires semantic document storage, chunking with metadata, and similarity-based retrieval using Supabase and pgvector.",
    "dependencies": [
      "@supabase/supabase-js",
      "langchain",
      "@langchain/openai",
      "@langchain/community"
    ],
    "codeContext": "import { createClient, SupabaseClient } from '@supabase/supabase-js';\nimport { SupabaseVectorStore } from '@langchain/community/vectorstores/supabase';\nimport { Embeddings } from '@langchain/core/embeddings';\nimport { RecursiveCharacterTextSplitter } from 'langchain/text_splitter';\n\ntype VectorDocument = { id: string; content: string; metadata: Record<string, any>; similarity?: number };\n\nexport class RAGManager {\n  private client: SupabaseClient;\n  private vectorStore: SupabaseVectorStore;\n\n  constructor(url: string, key: string, embeddings: Embeddings, tableName: string) {\n    this.client = createClient(url, key);\n    this.vectorStore = new SupabaseVectorStore(embeddings, {\n      client: this.client,\n      tableName: tableName,\n      queryName: 'match_documents',\n    });\n  }\n\n  async ingest(text: string, metadata: Record<string, any>): Promise<void> {\n    const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 1000, chunkOverlap: 200 });\n    const docs = await splitter.createDocuments([text], [metadata]);\n    await this.vectorStore.addDocuments(docs);\n  }\n\n  async search(query: string, filter: Record<string, any>, limit: number = 5): Promise<VectorDocument[]> {\n    const results = await this.client.rpc('match_documents', {\n      query_embedding: await this.vectorStore.embeddings.embedQuery(query),\n      match_threshold: 0.5,\n      match_count: limit,\n      filter_metadata: filter\n    });\n    return results.data || [];\n  }\n}",
    "rules": [
      "Always use the @> containment operator in the PostgreSQL RPC function to filter JSONB metadata, ensuring efficient index usage during similarity scans.",
      "Initialize the RecursiveCharacterTextSplitter with an explicit chunkOverlap to preserve semantic context across chunk boundaries during the ingest phase.",
      "Pair the SupabaseVectorStore with a custom PostgreSQL RPC function (match_documents) to allow for complex server-side metadata filtering that standard LangChain vector store abstractions often abstract away."
    ],
    "maxTokenEstimate": 420,
    "incompatibleWith": [
      "firebase-firestore-search",
      "local-storage-vector-cache"
    ]
  },
  {
    "id": "high-fidelity-motion-system",
    "triggerDescription": "Inject this pattern when building immersive, performance-optimized creative websites requiring scroll-synchronized reveals and high-performance animation hooks.",
    "dependencies": [
      "framer-motion",
      "react"
    ],
    "codeContext": "import { useState, useEffect, useRef, useCallback, ReactNode } from 'react';\nimport { motion, useReducedMotion } from 'framer-motion';\n\ntype EaseArray = [number, number, number, number];\nconst EASE_PREMIUM: EaseArray = [0.16, 1, 0.3, 1];\n\ninterface RevealProps {\n  children: ReactNode;\n  threshold?: number;\n  delay?: number;\n}\n\nexport const useScrollState = (threshold = 20) => {\n  const [state, setState] = useState({ isScrolled: false, progress: 0 });\n  const rafRef = useRef<number | null>(null);\n\n  const update = useCallback(() => {\n    const y = window.scrollY;\n    const height = document.documentElement.scrollHeight - window.innerHeight;\n    setState({\n      isScrolled: y > threshold,\n      progress: height > 0 ? Math.min(y / height, 1) : 0\n    });\n    rafRef.current = null;\n  }, [threshold]);\n\n  useEffect(() => {\n    const handle = () => {\n      if (rafRef.current === null) rafRef.current = requestAnimationFrame(update);\n    };\n    window.addEventListener('scroll', handle, { passive: true });\n    update();\n    return () => {\n      window.removeEventListener('scroll', handle);\n      if (rafRef.current) cancelAnimationFrame(rafRef.current);\n    };\n  }, [update]);\n  return state;\n};\n\nexport const MotionReveal = ({ children, delay = 0 }: RevealProps) => {\n  const reduced = useReducedMotion();\n  return (\n    <motion.div\n      initial={reduced ? { opacity: 0 } : { opacity: 0, y: 20 }}\n      whileInView={{ opacity: 1, y: 0 }}\n      viewport={{ once: true, margin: '-40px' }}\n      transition={{ duration: 0.6, delay, ease: EASE_PREMIUM }}\n    >\n      {children}\n    </motion.div>\n  );\n};",
    "rules": [
      "For plain viewport reveals, PREFER the template's <FadeIn>/<StaggerChildren> from '@/components/motion' over a bespoke MotionReveal; reserve this pattern's custom useScrollState hook for scroll-progress-synchronized effects (parallax, progress bars) the primitives don't provide, throttling its window scroll events with requestAnimationFrame and a ref-based guard to prevent layout thrashing.",
      "Implement useReducedMotion within the MotionReveal component to conditionally disable Y-axis translations for users with accessibility preferences.",
      "Utilize the whileInView prop with viewport.once: true to trigger entrance animations exactly once as elements enter the visible bounds of the document."
    ],
    "maxTokenEstimate": 450,
    "incompatibleWith": [
      "standard-css-animations",
      "gsap-scroll-trigger-legacy"
    ]
  },
  {
    "id": "headless-provider-abstraction",
    "triggerDescription": "Implement this pattern when integrating a headless third-party API requiring GraphQL data fetching, external-to-internal entity mapping, and remote state synchronization with local storage.",
    "dependencies": [
      "react",
      "@tanstack/react-query"
    ],
    "codeContext": "import { createContext, useContext, useState, useEffect, ReactNode } from 'react';\nimport { useQuery } from '@tanstack/react-query';\n\nconst API_URL = import.meta.env.VITE_API_URL;\n\nexport async function apiRequest<T>(query: string, variables = {}): Promise<T> {\n  const res = await fetch(API_URL, {\n    method: 'POST',\n    headers: { 'Content-Type': 'application/json' },\n    body: JSON.stringify({ query, variables }),\n  });\n  if (!res.ok) throw new Error('HTTP Error');\n  return res.json();\n}\n\ntype ExternalEntity = { node: { id: string; name: string } };\ntype InternalEntity = { id: string; displayName: string };\n\nconst mapEntity = (ext: ExternalEntity): InternalEntity => ({\n  id: ext.node.id,\n  displayName: ext.node.name,\n});\n\nexport function useEntities() {\n  return useQuery({\n    queryKey: ['entities'],\n    queryFn: async () => {\n      const data = await apiRequest<{ data: { items: { edges: ExternalEntity[] } } }>('QUERY');\n      return data.data.items.edges.map(mapEntity);\n    },\n  });\n}\n\ntype StateContextType = {\n  items: InternalEntity[];\n  addItem: (item: InternalEntity) => Promise<void>;\n  remoteId: string | null;\n};\n\nconst StateContext = createContext<StateContextType | undefined>(undefined);\n\nexport const StateProvider = ({ children }: { children: ReactNode }) => {\n  const [items, setItems] = useState<InternalEntity[]>([]);\n  const [remoteId, setRemoteId] = useState<string | null>(localStorage.getItem('remoteId'));\n\n  useEffect(() => {\n    if (remoteId) localStorage.setItem('remoteId', remoteId);\n    else localStorage.removeItem('remoteId');\n  }, [remoteId]);\n\n  const addItem = async (item: InternalEntity) => {\n    const res = await apiRequest<{ data: { id: string } }>('MUTATION', { id: item.id });\n    if (!remoteId && res.data.id) setRemoteId(res.data.id);\n    setItems((prev) => [...prev, item]);\n  };\n\n  return (\n    <StateContext.Provider value={{ items, addItem, remoteId }}>\n      {children}\n    </StateContext.Provider>\n  );\n};\n\nexport const useStateContext = () => {\n  const ctx = useContext(StateContext);\n  if (!ctx) throw new Error('useStateContext must be used within StateProvider');\n  return ctx;\n};",
    "rules": [
      "Always isolate the external provider's data structure from the application by mapping it to an internal interface (e.g., using a mapEntity function) immediately after fetching.",
      "Always synchronize persistent remote identifiers with localStorage inside a useEffect hook that uses the identifier as its sole dependency to guarantee reference retention across browser reloads.",
      "Always throw a descriptive Error inside the custom context consumer hook (useStateContext) if the context evaluates to undefined to enforce provider boundary constraints."
    ],
    "maxTokenEstimate": 480,
    "incompatibleWith": [
      "apollo-graphql-client",
      "redux-global-store"
    ]
  },
  {
    "id": "scroll-reveal-interaction",
    "triggerDescription": "Inject this pattern when the user needs to progressively reveal layout elements on scroll with staggered delays while respecting native accessibility motion preferences.",
    "dependencies": [
      "react"
    ],
    "codeContext": "import { useEffect, useRef, useState, forwardRef, type ReactNode } from 'react';\n\ninterface RevealProps {\n  children: ReactNode;\n  delayMs?: number;\n  distancePx?: number;\n  durationMs?: number;\n  threshold?: number;\n}\n\nexport const Reveal = forwardRef<HTMLDivElement, RevealProps>((\n  { children, delayMs = 0, distancePx = 14, durationMs = 620, threshold = 0.12 },\n  _ref\n) => {\n  const innerRef = useRef<HTMLDivElement>(null);\n  const [isVisible, setIsVisible] = useState(false);\n\n  const prefersReduced = typeof window !== 'undefined' &&\n    window.matchMedia('(prefers-reduced-motion: reduce)').matches;\n\n  useEffect(() => {\n    if (prefersReduced) { setIsVisible(true); return; }\n    const el = innerRef.current;\n    if (!el) return;\n\n    const observer = new IntersectionObserver(([entry]) => {\n      if (entry.isIntersecting) {\n        setIsVisible(true);\n        observer.disconnect();\n      }\n    }, { threshold });\n\n    observer.observe(el);\n    return () => observer.disconnect();\n  }, [prefersReduced, threshold]);\n\n  return (\n    <div\n      ref={innerRef}\n      style={{\n        opacity: isVisible ? 1 : 0,\n        transform: isVisible ? 'translateY(0)' : `translateY(${distancePx}px)`,\n        transition: prefersReduced ? 'none' : `opacity ${durationMs}ms cubic-bezier(.22,1,.36,1) ${delayMs}ms, transform ${durationMs}ms cubic-bezier(.22,1,.36,1) ${delayMs}ms`\n      }}\n    >\n      {children}\n    </div>\n  );\n});\nReveal.displayName = 'Reveal';",
    "rules": [
      "PREFER the template's shipped primitives: import { FadeIn, StaggerChildren } from '@/components/motion' and wrap content in <FadeIn> (with <StaggerChildren> for sequential lists) instead of hand-rolling this IntersectionObserver Reveal. Only reimplement the observer below when you must avoid the framer-motion dependency entirely; if you do, evaluate window.matchMedia('(prefers-reduced-motion: reduce)').matches synchronously before creating the observer and set visibility to true for reduced-motion users.",
      "Disconnect the IntersectionObserver immediately inside the observer callback when entry.isIntersecting evaluates to true to prevent redundant React state updates and unmount memory leaks.",
      "Apply transformation and opacity transitions strictly via inline styles to ensure the delayMs and durationMs React props are atomically bound to the render cycle without relying on external CSS classes."
    ],
    "maxTokenEstimate": 250,
    "incompatibleWith": [
      "framer-motion-reveal",
      "gsap-scroll-trigger"
    ]
  },
  {
    "id": "supabase-ecommerce-subscription",
    "triggerDescription": "Inject this pattern when the site sells products or plans: a persistent cart, displaying prices, and checkout handed to the server.",
    "dependencies": [
      "zustand",
      "@supabase/supabase-js"
    ],
    "codeContext": "// src/stores/cart.ts — the cart holds ONLY ids and quantities.\nimport { create } from 'zustand';\nimport { persist } from 'zustand/middleware';\n\ninterface CartLine { product_id: string; qty: number }\ninterface CartState {\n  lines: CartLine[];\n  add: (product_id: string) => void;\n  setQty: (product_id: string, qty: number) => void;\n  clear: () => void;\n}\n\nexport const useCart = create<CartState>()(\n  persist(\n    (set) => ({\n      lines: [],\n      add: (product_id) => set((s) => {\n        const found = s.lines.find((l) => l.product_id === product_id);\n        return { lines: found\n          ? s.lines.map((l) => (l.product_id === product_id ? { ...l, qty: l.qty + 1 } : l))\n          : [...s.lines, { product_id, qty: 1 }] };\n      }),\n      setQty: (product_id, qty) => set((s) => ({\n        lines: qty <= 0 ? s.lines.filter((l) => l.product_id !== product_id)\n          : s.lines.map((l) => (l.product_id === product_id ? { ...l, qty } : l)),\n      })),\n      clear: () => set({ lines: [] }),\n    }),\n    { name: 'cart' }\n  )\n);\n\n// Prices for DISPLAY come from the public products table\n// (comment on table public.products is 'wyrd:read=public').\n// Checkout: the server recomputes the total (see nebu-server-priced-order).\nimport { supabase } from '@/lib/supabase';\nexport async function checkout() {\n  if (!supabase) return { error: 'La compra funciona en el sitio publicado.' };\n  const items = useCart.getState().lines;\n  const { data, error } = await supabase.functions.invoke('create-order', { body: { items } });\n  if (error) return { error: 'No se pudo crear el pedido' };\n  useCart.getState().clear();\n  return { orderId: data.order_id as string, total: data.total as number };\n}\n// Subscriptions: same rule — the plan id goes to the server, the server looks up the price.",
    "rules": [
      "The cart stores ONLY product ids and quantities. Prices shown come from the public products table; the total that is charged is always computed on the server (nebu-server-priced-order).",
      "Checkout calls supabase.functions.invoke('create-order', …); the browser never inserts orders directly and never sends a price, total or status.",
      "products is public read (comment on table public.products is 'wyrd:read=public'); orders are private: admins via has_role, each buyer reads only rows with user_id = auth.uid()."
    ],
    "maxTokenEstimate": 607,
    "incompatibleWith": []
  },
  {
    "id": "hybrid-domain-routing",
    "triggerDescription": "Inject this pattern when an application needs to serve multiple distinct business verticals or sub-apps with independent layouts and seamless page transitions under a single unified SPA.",
    "dependencies": [
      "react-router-dom",
      "framer-motion",
      "react"
    ],
    "codeContext": "import React, { cloneElement } from 'react';\nimport { BrowserRouter, Routes, Route, useLocation, useOutlet } from 'react-router-dom';\nimport { AnimatePresence, motion } from 'framer-motion';\n\nexport const AnimatedOutlet = () => {\n  const location = useLocation();\n  const outlet = useOutlet();\n  return (\n    <AnimatePresence mode=\"wait\">\n      <motion.div\n        key={location.pathname}\n        initial={{ opacity: 0 }}\n        animate={{ opacity: 1 }}\n        exit={{ opacity: 0 }}\n      >\n        {outlet && cloneElement(outlet, { key: location.pathname })}\n      </motion.div>\n    </AnimatePresence>\n  );\n};\n\nexport const DomainALayout = () => (\n  <div className=\"layout-a\">\n    <AnimatedOutlet />\n  </div>\n);\n\nexport const DomainBLayout = () => (\n  <div className=\"layout-b\">\n    <AnimatedOutlet />\n  </div>\n);\n\nexport const HybridRoutes = () => {\n  const location = useLocation();\n  const topKey = '/' + (location.pathname.split('/')[1] || '');\n\n  return (\n    <AnimatePresence mode=\"wait\">\n      <Routes location={location} key={topKey}>\n        <Route path=\"/\" element={<div>Root</div>} />\n        <Route element={<DomainALayout />}>\n          <Route path=\"/app-a\" element={<div>A Index</div>} />\n          <Route path=\"/app-a/sub\" element={<div>A Sub</div>} />\n        </Route>\n        <Route element={<DomainBLayout />}>\n          <Route path=\"/app-b\" element={<div>B Index</div>} />\n          <Route path=\"/app-b/sub\" element={<div>B Sub</div>} />\n        </Route>\n      </Routes>\n    </AnimatePresence>\n  );\n};\n\nexport const App = () => (\n  <BrowserRouter>\n    <HybridRoutes />\n  </BrowserRouter>\n);",
    "rules": [
      "Always derive the top-level Routes component's key prop using the first path segment (e.g., location.pathname.split('/')[1]) to force layout-level unmount/remount transitions when switching between distinct hybrid domains.",
      "Always wrap the nested route rendering logic in an AnimatedOutlet that clones the useOutlet() result with a key set to location.pathname to prevent stale component rendering during exit animations.",
      "Always wrap both the top-level Routes and nested motion.div components in AnimatePresence with mode='wait' to ensure the outgoing layout or page fully animates out before the incoming one mounts."
    ],
    "maxTokenEstimate": 250,
    "incompatibleWith": [
      "standard-single-layout-router"
    ]
  },
  {
    "id": "serverless-ai-integration-flow",
    "triggerDescription": "Inject this pattern when the site calls an AI model (assistant, recommendations, text generation): the Edge Function that holds the key and the browser call with a fallback.",
    "dependencies": [],
    "codeContext": "// supabase/functions/asistente/index.ts — the AI key lives ONLY here.\nimport { z } from 'npm:zod@3';\n\nconst cors = {\n  'Access-Control-Allow-Origin': '*',\n  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',\n};\nconst json = (status: number, body: unknown) =>\n  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });\n\nconst Body = z.object({ pregunta: z.string().min(1).max(1000) });\n\nDeno.serve(async (req) => {\n  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });\n  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');\n  if (!apiKey) return json(500, { error: 'Falta ANTHROPIC_API_KEY' });\n\n  const parsed = Body.safeParse(await req.json().catch(() => null));\n  if (!parsed.success) return json(400, { error: 'Pregunta inválida' });\n\n  const res = await fetch('https://api.anthropic.com/v1/messages', {\n    method: 'POST',\n    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },\n    body: JSON.stringify({\n      model: 'claude-haiku-4-5',\n      max_tokens: 500,\n      system: 'Eres el asistente de este negocio. Responde breve, en español, sólo sobre sus servicios. ' +\n        'Si alguien menciona hacerse daño, responde con empatía y comparte la Línea de la Vida (800 911 2000).',\n      messages: [{ role: 'user', content: parsed.data.pregunta }],\n    }),\n  });\n  if (!res.ok) return json(502, { error: 'El asistente no está disponible' });\n  const data = await res.json();\n  return json(200, { respuesta: data.content?.[0]?.text ?? '' });\n});\n\n// Browser: const { data, error } = await supabase.functions.invoke('asistente', { body: { pregunta } });\n// On error show a friendly fallback (contact link) — the page never breaks.",
    "rules": [
      "The AI key is read ONLY in the Edge Function with Deno.env.get('ANTHROPIC_API_KEY') (or the provider's usual name); reply 500 naming the key when it is missing. Imports only with npm: specifiers.",
      "Validate the input with zod and cap its length and max_tokens; the browser calls supabase.functions.invoke and shows a friendly fallback on error.",
      "A public-facing assistant must answer self-harm mentions with empathy and a crisis line (México: Línea de la Vida 800 911 2000)."
    ],
    "maxTokenEstimate": 609,
    "incompatibleWith": []
  },
  {
    "id": "saas-protected-dashboard-shell",
    "triggerDescription": "Inject this pattern when building an admin panel or client panel behind login: the panel pages, their layout with sidebar navigation, and how Wyrd mounts them.",
    "dependencies": [
      "react-router-dom"
    ],
    "codeContext": "// Panel pages live in their own folders; Wyrd mounts them in src/App.tsx under the role guard:\n//   src/pages/admin/AdminDashboard.tsx -> /admin           (a Dashboard/Resumen/Index page is the panel home)\n//   src/pages/admin/AdminClientes.tsx  -> /admin/clientes  (file name without the \"Admin\" prefix)\n//   src/pages/cliente/MisCitas.tsx     -> /cliente/mis-citas\n// Every panel page ends with `export default <PageName>;` (Wyrd loads it lazily).\n// Optional layout YOU write: src/components/admin/AdminLayout.tsx (or src/components/cliente/ClienteLayout.tsx).\n// It is a NAMED export and renders <Outlet />; Wyrd uses it when the file exists.\nimport { NavLink, Outlet } from 'react-router-dom';\nimport { cn } from '@/lib/utils';\nimport { useAuth } from '@/modules/accounts/AuthContext';\n\nconst link = ({ isActive }: { isActive: boolean }) =>\n  cn('block rounded-md px-3 py-2 text-sm', isActive ? 'bg-muted font-medium' : 'text-muted-foreground');\n\nexport function AdminLayout() {\n  const { signOut } = useAuth();\n  return (\n    <div className=\"flex min-h-screen\">\n      <aside className=\"w-60 shrink-0 border-r p-4 space-y-1\">\n        <NavLink to=\"/admin\" end className={link}>Resumen</NavLink>\n        <NavLink to=\"/admin/clientes\" className={link}>Clientes</NavLink>\n        <button onClick={signOut} className=\"mt-6 px-3 text-sm text-muted-foreground\">Cerrar sesión</button>\n      </aside>\n      <main className=\"flex-1 p-6\"><Outlet /></main>\n    </div>\n  );\n}",
    "rules": [
      "Never write RequireRole, RequireAuth, a login page or routing in src/App.tsx: Wyrd installs the guard and mounts every page found in src/pages/admin/ (guard: admin) and src/pages/cliente/ (guard: cliente).",
      "Panel pages live OUTSIDE the public <Layout /> (no public Header/Footer) — Wyrd does that. Every sidebar link must point to a page created in this same plan, using the route shown above.",
      "The guard only decides what to SHOW. Every table the panel reads or writes must have policies with public.has_role(auth.uid(), 'admin') (nebu-roles-has-role) — the panel never relies on the guard for security."
    ],
    "maxTokenEstimate": 560,
    "incompatibleWith": []
  },
  {
    "id": "react-context-rbac",
    "triggerDescription": "Inject this pattern when parts of the UI must appear only for some roles (an admin-only button, a section only clients see).",
    "dependencies": [],
    "codeContext": "// src/components/admin/Can.tsx — show/hide UI by role.\n// COSMETIC ONLY: hiding a button is not security. The database decides with\n// has_role() in each table's policies (see nebu-roles-has-role).\nimport type { ReactNode } from 'react';\nimport { useAuth, type AppRole } from '@/modules/accounts/AuthContext';\n\nexport function Can({ role, children, fallback = null }: { role: AppRole; children: ReactNode; fallback?: ReactNode }) {\n  const { roles } = useAuth();\n  return <>{roles.includes(role) ? children : fallback}</>;\n}\n\n// Usage inside the admin panel:\n// <Can role=\"admin\"><Button onClick={deleteCliente}>Eliminar</Button></Can>\n\n// Matching SQL (the real lock) — a 'cliente' may read, only 'admin' may delete:\n// create policy \"admins delete pedidos\" on public.pedidos\n//   for delete to authenticated using (public.has_role(auth.uid(), 'admin'));",
    "rules": [
      "Read roles from useAuth() (supabase-react-auth-context), which loads them from user_roles. NEVER keep the role in component state the user can change (no setRole), never in localStorage.",
      "<Can role=\"admin\"> is cosmetic. For every action it hides, add the matching database policy using public.has_role(auth.uid(), 'admin') so the action also fails if someone calls it from the console.",
      "Prefer one role check per action in the database over a big client-side permission map; keep the UI map only for showing/hiding."
    ],
    "maxTokenEstimate": 371,
    "incompatibleWith": []
  },
  {
    "id": "integrated-conversational-ai-agent",
    "triggerDescription": "Inject this pattern when the application requires an interactive, context-aware AI chat interface that maintains local conversation history and integrates dynamically injected application state.",
    "dependencies": [
      "react"
    ],
    "codeContext": "import { useState, useRef, useEffect, useCallback } from 'react';\n\ninterface Message { role: 'agent' | 'user'; text: string; }\n\nexport const AgentChat = ({ endpoint, fetchContext }: { endpoint: string; fetchContext: () => string }) => {\n  const [messages, setMessages] = useState<Message[]>([]);\n  const [input, setInput] = useState('');\n  const [isLoading, setIsLoading] = useState(false);\n  const scrollRef = useRef<HTMLDivElement>(null);\n\n  useEffect(() => {\n    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;\n  }, [messages]);\n\n  const sendMessage = useCallback(async (text: string) => {\n    if (!text.trim() || isLoading) return;\n    setMessages(prev => [...prev, { role: 'user', text }]);\n    setInput('');\n    setIsLoading(true);\n\n    const apiMessages = [...messages.map(m => ({\n      role: m.role === 'agent' ? 'assistant' : 'user',\n      content: m.text\n    })), { role: 'user', content: text }];\n\n    try {\n      const res = await fetch(endpoint, {\n        method: 'POST',\n        headers: { 'Content-Type': 'application/json' },\n        body: JSON.stringify({ messages: apiMessages, context: fetchContext() }),\n      });\n      const data = await res.json();\n      setMessages(prev => [...prev, { role: 'agent', text: data.reply }]);\n    } catch {\n      setMessages(prev => [...prev, { role: 'agent', text: 'Error processing request' }]);\n    } finally {\n      setIsLoading(false);\n    }\n  }, [messages, isLoading, endpoint, fetchContext]);\n\n  return (\n    <div>\n      <div ref={scrollRef} style={{ overflowY: 'auto', height: '300px' }}>\n        {messages.map((m, i) => <div key={i}>{m.text}</div>)}\n      </div>\n      <input value={input} onChange={e => setInput(e.target.value)} disabled={isLoading} />\n      <button onClick={() => sendMessage(input)} disabled={isLoading}>Send</button>\n    </div>\n  );\n};",
    "rules": [
      "Manage scroll positioning via a useEffect hook dependent on the messages array, updating scrollRef.current.scrollTop to match scrollRef.current.scrollHeight to keep the newest messages visible.",
      "Map internal application message roles ('agent' | 'user') to standardized LLM API roles ('assistant' | 'user') immediately before constructing the fetch payload.",
      "Block the sendMessage execution early if the input text is empty (after trimming) or if the isLoading state is true to prevent duplicate or empty network requests."
    ],
    "maxTokenEstimate": 380,
    "incompatibleWith": [
      "stateless-chat-prompt",
      "global-window-chat-widget"
    ]
  },
  {
    "id": "compound-component-architecture",
    "triggerDescription": "Use this pattern when building complex UI elements that require shared state across multiple sub-components without prop drilling.",
    "dependencies": [
      "react"
    ],
    "codeContext": "import React, { createContext, useContext, useMemo, useState } from 'react';\n\ninterface StateContextType {\n  isOpen: boolean;\n  toggle: () => void;\n}\n\nconst StateContext = createContext<StateContextType | undefined>(undefined);\n\nexport function useComponentState() {\n  const context = useContext(StateContext);\n  if (!context) throw new Error('Must be used within RootComponent');\n  return context;\n}\n\nexport interface RootProps extends React.HTMLAttributes<HTMLDivElement> {\n  initialOpen?: boolean;\n}\n\nexport const RootComponent: React.FC<RootProps> = ({ initialOpen = false, children, ...props }) => {\n  const [isOpen, setIsOpen] = useState(initialOpen);\n  const value = useMemo(() => ({ isOpen, toggle: () => setIsOpen(p => !p) }), [isOpen]);\n\n  return (\n    <StateContext.Provider value={value}>\n      <div {...props}>{children}</div>\n    </StateContext.Provider>\n  );\n};\n\nexport const TriggerComponent = React.forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(\n  ({ onClick, ...props }, ref) => {\n    const { toggle } = useComponentState();\n    return <button ref={ref} onClick={(e) => { toggle(); onClick?.(e); }} {...props} />;\n  }\n);\nTriggerComponent.displayName = 'TriggerComponent';\n\nexport const ContentComponent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(\n  ({ ...props }, ref) => {\n    const { isOpen } = useComponentState();\n    if (!isOpen) return null;\n    return <div ref={ref} {...props} />;\n  }\n);\nContentComponent.displayName = 'ContentComponent';",
    "rules": [
      "Always enforce boundary checks in the custom hook by throwing an Error if the context resolves to undefined to strictly prevent usage of sub-components outside the RootComponent provider.",
      "Always wrap the Context.Provider value payload in a useMemo hook referencing exact state dependencies to prevent unnecessary re-renders of all leaf consumers when the parent component updates.",
      "Always wrap leaf UI elements in React.forwardRef and explicitly assign the displayName property to ensure standard DOM node accessibility and preserve React DevTools traceability."
    ],
    "maxTokenEstimate": 250,
    "incompatibleWith": [
      "monolithic-render-functions",
      "prop-drilling-architecture"
    ]
  },
  {
    "id": "supabase-tanstack-query-setup",
    "triggerDescription": "Inject this pattern when the app needs cached data fetching with TanStack Query over Supabase: the QueryClientProvider setup and query/mutation hooks with cache invalidation.",
    "dependencies": [
      "@tanstack/react-query",
      "@supabase/supabase-js"
    ],
    "codeContext": "// src/main.tsx — one QueryClient for the whole app (the template has none yet).\nimport { QueryClient, QueryClientProvider } from '@tanstack/react-query';\nconst queryClient = new QueryClient({\n  defaultOptions: { queries: { staleTime: 60_000, retry: 1, refetchOnWindowFocus: false } },\n});\n// root.render(<QueryClientProvider client={queryClient}><App /></QueryClientProvider>);\n\n// src/hooks/useServicios.ts — read + write with cache invalidation.\nimport { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';\nimport { supabase } from '@/lib/supabase';\n\nexport interface Servicio { id: string; nombre: string; precio: number; activo: boolean }\n\nexport function useServicios() {\n  return useQuery({\n    queryKey: ['servicios'],\n    enabled: Boolean(supabase),\n    queryFn: async (): Promise<Servicio[]> => {\n      const { data, error } = await supabase!.from('servicios').select('id, nombre, precio, activo').order('nombre');\n      if (error) throw error;\n      return data ?? [];\n    },\n  });\n}\n\nexport function useGuardarServicio() {\n  const qc = useQueryClient();\n  return useMutation({\n    mutationFn: async (s: Omit<Servicio, 'id'> & { id?: string }) => {\n      if (!supabase) throw new Error('Sin base de datos');\n      const { error } = s.id\n        ? await supabase.from('servicios').update(s).eq('id', s.id)\n        : await supabase.from('servicios').insert(s);\n      if (error) throw error;\n    },\n    onSuccess: () => qc.invalidateQueries({ queryKey: ['servicios'] }),\n  });\n}",
    "rules": [
      "The template has no QueryClientProvider: create ONE QueryClient in src/main.tsx and wrap <App /> once. Never create a QueryClient inside a component.",
      "Use the template client (import { supabase } from '@/lib/supabase'); set enabled: Boolean(supabase) on queries and throw a clear error in mutations when it is null.",
      "Every mutation invalidates the queryKey it changes; select explicit columns; never put role/status values chosen by the visitor into an insert."
    ],
    "maxTokenEstimate": 534,
    "incompatibleWith": []
  },
  {
    "id": "supabase-entity-crm-pattern",
    "triggerDescription": "Inject this pattern when the admin panel manages a list of records (clients, appointments, orders, products): list with loading/empty/error states, create, edit and delete.",
    "dependencies": [
      "@supabase/supabase-js"
    ],
    "codeContext": "// src/hooks/useClientes.ts — admin-panel CRUD. RLS (has_role 'admin') is the\n// lock; this hook only talks to the table.\nimport { useCallback, useEffect, useState } from 'react';\nimport { supabase } from '@/lib/supabase';\n\nexport interface Cliente { id: string; nombre: string; email: string | null; telefono: string | null; created_at: string }\ntype ClienteInput = Pick<Cliente, 'nombre' | 'email' | 'telefono'>;\n\nexport function useClientes() {\n  const [clientes, setClientes] = useState<Cliente[]>([]);\n  const [loading, setLoading] = useState(true);\n  const [error, setError] = useState<string | null>(null);\n\n  const load = useCallback(async () => {\n    if (!supabase) { setLoading(false); return; }\n    setLoading(true);\n    const { data, error } = await supabase\n      .from('clientes')\n      .select('id, nombre, email, telefono, created_at')\n      .order('created_at', { ascending: false });\n    setError(error ? error.message : null);\n    setClientes(data ?? []);\n    setLoading(false);\n  }, []);\n\n  useEffect(() => { void load(); }, [load]);\n\n  const save = async (input: ClienteInput, id?: string) => {\n    if (!supabase) return 'Sin base de datos';\n    const { error } = id\n      ? await supabase.from('clientes').update(input).eq('id', id)\n      : await supabase.from('clientes').insert(input);\n    if (!error) await load();\n    return error ? error.message : null;\n  };\n\n  const remove = async (id: string) => {\n    if (!supabase) return 'Sin base de datos';\n    const { error } = await supabase.from('clientes').delete().eq('id', id);\n    if (!error) await load();\n    return error ? error.message : null;\n  };\n\n  return { clientes, loading, error, save, remove, reload: load };\n}\n\n// Page: table + search + empty state + dialog form (components/ui/dialog).\n// Never write role/status columns from here unless the table's policy is\n// admin-only; never touch user_roles from the browser (use the admin Edge Function).",
    "rules": [
      "One hook per table (src/hooks/use<Entity>.ts) using import { supabase } from '@/lib/supabase', guarding if (!supabase), selecting explicit columns and returning error messages instead of throwing into the page.",
      "The table's migration must include admin policies with public.has_role(auth.uid(), 'admin') for all operations; NEVER \"to authenticated using (true)\" — logged-in clients would see everyone's data.",
      "Never write to user_roles or any role column from the browser; creating accounts or changing roles goes through the admin Edge Function (nebu-admin-user-management)."
    ],
    "maxTokenEstimate": 670,
    "incompatibleWith": []
  },
  {
    "id": "rhf-zod-validation",
    "triggerDescription": "Inject this pattern when the user needs a TypeScript form with schema-driven validation, field-level error display, and the ability to surface server-side errors back into specific form fields after a failed API call.",
    "dependencies": [
      "react-hook-form",
      "@hookform/resolvers",
      "zod"
    ],
    "codeContext": "import { useForm } from 'react-hook-form';\nimport { zodResolver } from '@hookform/resolvers/zod';\nimport { z } from 'zod';\n\nconst EntitySchema = z.object({\n  name: z.string().min(1, { message: 'Name is required' }),\n  email: z\n    .string()\n    .min(1, { message: 'Email is required' })\n    .email({ message: 'Must be a valid email' }),\n  password: z.string().min(8, { message: 'Password must be at least 8 characters' }),\n});\n\ntype EntityFormValues = z.infer<typeof EntitySchema>;\n\nexport function useEntityForm() {\n  const form = useForm<EntityFormValues>({\n    resolver: zodResolver(EntitySchema),\n    mode: 'onChange',\n    defaultValues: { name: '', email: '', password: '' },\n  });\n\n  const onSubmit = form.handleSubmit(async (data: EntityFormValues) => {\n    try {\n      const response = await fetch('/api/entities', {\n        method: 'POST',\n        headers: { 'Content-Type': 'application/json' },\n        body: JSON.stringify(data),\n      });\n      if (!response.ok) {\n        const body = await response.json();\n        if (response.status === 409) {\n          form.setError('email', { type: 'server', message: body.error ?? 'Email already in use' });\n        } else {\n          form.setError('root', { type: 'server', message: body.error ?? 'An unexpected error occurred' });\n        }\n        return;\n      }\n    } catch {\n      form.setError('root', { type: 'server', message: 'Network error' });\n    }\n  });\n\n  return { form, onSubmit };\n}\n\nexport function EntityForm() {\n  const { form, onSubmit } = useEntityForm();\n  const { formState: { errors, isSubmitting } } = form;\n\n  return (\n    <form onSubmit={onSubmit}>\n      <input {...form.register('email')} />\n      {errors.email && <span>{errors.email.message}</span>}\n      {errors.root && <span>{errors.root.message}</span>}\n      <button type=\"submit\" disabled={isSubmitting}>Submit</button>\n    </form>\n  );\n}",
    "rules": [
      "Declare `type EntityFormValues = z.infer<typeof EntitySchema>` and pass it as the generic to `useForm<EntityFormValues>` so TypeScript enforces that form.register, form.setError, and form.getValues all accept only keys that exist in the schema.",
      "Call `form.setError('email', { type: 'server', message: '...' })` inside the async submit handler after a non-OK response to inject server-returned errors into the field-level errors.email.message without re-running Zod validation.",
      "Pass `mode: 'onChange'` to useForm so that after setError fires on a field, the next valid keystroke in that field clears the error via reValidateMode (which defaults to 'onChange') without requiring a full re-submit."
    ],
    "maxTokenEstimate": 410,
    "incompatibleWith": []
  },
  {
    "id": "stripe-checkout-webhook",
    "triggerDescription": "Inject this pattern when the user wants card payments with Stripe: create a Stripe Checkout session for an existing order and confirm the payment when the buyer returns.",
    "dependencies": [
      "stripe"
    ],
    "codeContext": "// supabase/functions/stripe-checkout/index.ts — two actions, both by a logged-in user.\n//  \"create\": order_id → Stripe Checkout URL (amount from the ORDER in the database)\n//  \"confirm\": session_id → asks Stripe if it was paid → marks the order paid\n// (Wyrd deploys functions with login required, so no unauthenticated webhook.)\nimport { createClient } from 'npm:@supabase/supabase-js@2';\nimport Stripe from 'npm:stripe@17';\n\nconst cors = {\n  'Access-Control-Allow-Origin': '*',\n  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',\n};\nconst json = (status: number, body: unknown) =>\n  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });\n\nDeno.serve(async (req) => {\n  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });\n  const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');\n  if (!stripeKey) return json(500, { error: 'Falta STRIPE_SECRET_KEY' });\n  const stripe = new Stripe(stripeKey);\n  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);\n\n  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');\n  const { data: caller } = await admin.auth.getUser(token);\n  if (!caller?.user) return json(401, { error: 'Inicia sesión' });\n\n  const body = await req.json().catch(() => ({}));\n  const { data: order } = await admin.from('orders')\n    .select('id, user_id, total, estado').eq('id', body.order_id).maybeSingle();\n  if (!order || order.user_id !== caller.user.id) return json(404, { error: 'Pedido no encontrado' });\n\n  if (body.action === 'create') {\n    const origin = req.headers.get('origin') ?? '';\n    const session = await stripe.checkout.sessions.create({\n      mode: 'payment',\n      line_items: [{ quantity: 1, price_data: { currency: 'mxn', unit_amount: Math.round(Number(order.total) * 100), product_data: { name: 'Pedido ' + order.id.slice(0, 8) } } }],\n      metadata: { order_id: order.id },\n      success_url: origin + '/pago-exitoso?session_id={CHECKOUT_SESSION_ID}&order_id=' + order.id,\n      cancel_url: origin + '/carrito',\n    });\n    return json(200, { url: session.url });\n  }\n\n  if (body.action === 'confirm') {\n    const session = await stripe.checkout.sessions.retrieve(String(body.session_id));\n    if (session.metadata?.order_id !== order.id) return json(400, { error: 'Sesión de pago no corresponde' });\n    if (session.payment_status !== 'paid') return json(200, { paid: false });\n    await admin.from('orders').update({ estado: 'pagado' }).eq('id', order.id);\n    return json(200, { paid: true });\n  }\n  return json(400, { error: 'Acción desconocida' });\n});\n\n// Browser: const { data } = await supabase.functions.invoke('stripe-checkout', { body: { action: 'create', order_id } });\n// window.location.assign(data.url);  — on /pago-exitoso call action 'confirm' with session_id + order_id.",
    "rules": [
      "Stripe runs ONLY in an Edge Function with import Stripe from 'npm:stripe@17' and Deno.env.get('STRIPE_SECRET_KEY'); the amount comes from the order stored in the database, never from the request.",
      "Verify the caller with auth.getUser(token) and check the order belongs to them before creating or confirming a session.",
      "Confirm on return (action \"confirm\" with session_id) by asking Stripe for payment_status — Wyrd deploys functions with login required, so do not rely on an unauthenticated Stripe webhook."
    ],
    "maxTokenEstimate": 896,
    "incompatibleWith": []
  },
  {
    "id": "mercadopago-checkout",
    "triggerDescription": "Inject this pattern when the user wants payments with Mercado Pago (card): create a Mercado Pago Checkout Pro preference for an existing order and confirm the payment when the buyer returns.",
    "dependencies": [],
    "codeContext": "// supabase/functions/mercadopago-checkout/index.ts — two actions, both by a logged-in user.\n//  \"create\": order_id → Mercado Pago Checkout Pro URL (amount from the ORDER in the database, MXN)\n//  \"confirm\": order_id → asks Mercado Pago for the payments of that order → marks it paid if approved\n// (Wyrd deploys functions with login required, so no unauthenticated webhook. Card payments only:\n//  OXXO/SPEI settle later and need a webhook, so they stay \"pendiente\" here.)\nimport { createClient } from 'npm:@supabase/supabase-js@2';\n\nconst cors = {\n  'Access-Control-Allow-Origin': '*',\n  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',\n};\nconst json = (status: number, body: unknown) =>\n  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });\n\nDeno.serve(async (req) => {\n  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });\n  const mpToken = Deno.env.get('MERCADOPAGO_ACCESS_TOKEN');\n  if (!mpToken) return json(500, { error: 'Falta MERCADOPAGO_ACCESS_TOKEN' });\n  const mp = { Authorization: 'Bearer ' + mpToken, 'Content-Type': 'application/json' };\n  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);\n\n  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');\n  const { data: caller } = await admin.auth.getUser(token);\n  if (!caller?.user) return json(401, { error: 'Inicia sesión' });\n\n  const body = await req.json().catch(() => ({}));\n  const { data: order } = await admin.from('orders')\n    .select('id, user_id, total, estado').eq('id', body.order_id).maybeSingle();\n  if (!order || order.user_id !== caller.user.id) return json(404, { error: 'Pedido no encontrado' });\n\n  if (body.action === 'create') {\n    const origin = req.headers.get('origin') ?? '';\n    if (!origin.startsWith('https://')) return json(400, { error: 'El sitio debe estar publicado en https' });\n    const res = await fetch('https://api.mercadopago.com/checkout/preferences', {\n      method: 'POST',\n      headers: mp,\n      body: JSON.stringify({\n        items: [{ title: 'Pedido ' + order.id.slice(0, 8), quantity: 1, unit_price: Number(Number(order.total).toFixed(2)), currency_id: 'MXN' }],\n        external_reference: order.id,\n        back_urls: { success: origin + '/pago-exitoso?order_id=' + order.id, pending: origin + '/pago-exitoso?order_id=' + order.id, failure: origin + '/carrito' },\n        auto_return: 'approved',\n      }),\n    });\n    const pref = await res.json().catch(() => ({}));\n    if (!res.ok || !pref.init_point) return json(502, { error: 'No se pudo iniciar el pago' });\n    return json(200, { url: pref.init_point });\n  }\n\n  if (body.action === 'confirm') {\n    const q = new URLSearchParams({ external_reference: order.id, sort: 'date_created', criteria: 'desc', range: 'date_created', begin_date: 'NOW-30DAYS', end_date: 'NOW' });\n    const res = await fetch('https://api.mercadopago.com/v1/payments/search?' + q, { headers: mp });\n    const found = await res.json().catch(() => ({}));\n    if (!res.ok) return json(502, { error: 'No se pudo consultar el pago' });\n    const paid = (found.results ?? []).some((p: any) =>\n      p.status === 'approved' && p.external_reference === order.id && p.currency_id === 'MXN' &&\n      Math.abs(Number(p.transaction_amount) - Number(order.total)) < 0.01);\n    if (!paid) return json(200, { paid: false });\n    await admin.from('orders').update({ estado: 'pagado' }).eq('id', order.id);\n    return json(200, { paid: true });\n  }\n  return json(400, { error: 'Acción desconocida' });\n});\n\n// Browser: const { data } = await supabase.functions.invoke('mercadopago-checkout', { body: { action: 'create', order_id } });\n// window.location.assign(data.url);  — on /pago-exitoso call action 'confirm' with order_id.",
    "rules": [
      "Mercado Pago runs ONLY in an Edge Function with fetch to https://api.mercadopago.com and Deno.env.get('MERCADOPAGO_ACCESS_TOKEN'); the amount (MXN) comes from the order stored in the database, never from the request.",
      "Verify the caller with auth.getUser(token) and check the order belongs to them before creating or confirming a payment.",
      "Confirm on return (action \"confirm\") by searching the payments of that order_id in Mercado Pago and requiring status approved with the same amount; never trust a status or payment id sent by the browser. Do not rely on an unauthenticated webhook; OXXO/SPEI are out of scope."
    ],
    "maxTokenEstimate": 1000,
    "incompatibleWith": []
  },
  {
    "id": "supabase-realtime-subscription",
    "triggerDescription": "Inject this pattern when a screen must update live when rows change (new orders in the admin panel, a status change the client should see).",
    "dependencies": [
      "@supabase/supabase-js"
    ],
    "codeContext": "// src/hooks/useRealtimeTable.ts — live updates for one table.\n// Realtime respects RLS: each user only receives rows their policies allow.\n// The table must be in the publication (migration):\n//   alter publication supabase_realtime add table public.pedidos;\nimport { useEffect } from 'react';\nimport { supabase } from '@/lib/supabase';\n\nexport function useRealtimeTable(table: string, onChange: () => void, filter?: string) {\n  useEffect(() => {\n    if (!supabase) return;\n    const client = supabase;\n    const channel = client\n      .channel('rt-' + table + (filter ? '-' + filter : ''))\n      .on('postgres_changes', { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) }, () => onChange())\n      .subscribe();\n    return () => { void client.removeChannel(channel); };\n  }, [table, filter, onChange]);\n}\n\n// Usage (admin panel): refetch the list when anything changes.\n// const { reload } = useClientes();\n// useRealtimeTable('pedidos', reload);\n// Client panel: pass the client's filter, e.g. 'cliente_id=eq.' + clienteId.",
    "rules": [
      "Use the template client and guard if (!supabase); always remove the channel in the effect cleanup.",
      "The table must be added to the supabase_realtime publication in a migration; realtime respects RLS, so the same has_role / own-rows policies decide who receives what.",
      "On a change, refetch through the existing hook instead of patching local state by hand with the payload."
    ],
    "maxTokenEstimate": 388,
    "incompatibleWith": []
  },
  {
    "id": "tanstack-query-optimistic-update",
    "triggerDescription": "Inject this pattern when the user needs a TanStack Query mutation that instantly updates the UI before the server responds, rolls back to the previous cache state if the server returns an error, and then invalidates the query to sync authoritative data after the mutation settles.",
    "dependencies": [
      "@tanstack/react-query"
    ],
    "codeContext": "import {\n  useMutation,\n  useQueryClient,\n  type QueryClient,\n} from '@tanstack/react-query';\n\ntype Entity = { id: string; name: string; updatedAt: string };\ntype UpdateEntityInput = { id: string; name: string };\ntype UpdateEntityContext = { previousEntities: Entity[] | undefined };\n\nconst ENTITY_QUERY_KEY = ['entities'] as const;\n\nasync function updateEntityApi(input: UpdateEntityInput): Promise<Entity> {\n  const res = await fetch(`/api/entities/${input.id}`, {\n    method: 'PATCH',\n    headers: { 'Content-Type': 'application/json' },\n    body: JSON.stringify({ name: input.name }),\n  });\n  if (!res.ok) throw new Error(await res.text());\n  return res.json() as Promise<Entity>;\n}\n\nexport function useUpdateEntity() {\n  const queryClient: QueryClient = useQueryClient();\n\n  return useMutation<Entity, Error, UpdateEntityInput, UpdateEntityContext>({\n    mutationFn: updateEntityApi,\n\n    onMutate: async (input: UpdateEntityInput): Promise<UpdateEntityContext> => {\n      await queryClient.cancelQueries({ queryKey: ENTITY_QUERY_KEY });\n      const previousEntities = queryClient.getQueryData<Entity[]>(ENTITY_QUERY_KEY);\n      queryClient.setQueryData<Entity[]>(ENTITY_QUERY_KEY, (old = []) =>\n        old.map((e) => (e.id === input.id ? { ...e, name: input.name } : e)),\n      );\n      return { previousEntities };\n    },\n\n    onError: (_err: Error, _input: UpdateEntityInput, context: UpdateEntityContext | undefined) => {\n      if (context?.previousEntities !== undefined) {\n        queryClient.setQueryData<Entity[]>(ENTITY_QUERY_KEY, context.previousEntities);\n      }\n    },\n\n    onSettled: () => {\n      queryClient.invalidateQueries({ queryKey: ENTITY_QUERY_KEY });\n    },\n  });\n}",
    "rules": [
      "Call `await queryClient.cancelQueries({ queryKey: ENTITY_QUERY_KEY })` as the first statement inside onMutate to abort any in-flight fetches for that query key before applying the optimistic update, preventing a stale server response from overwriting the optimistic state after setQueryData runs.",
      "Declare the useMutation generic as `useMutation<Entity, Error, UpdateEntityInput, UpdateEntityContext>` so TypeScript enforces that context in onError and onSettled is typed as UpdateEntityContext | undefined, preventing unchecked property access on the rollback object.",
      "Call `queryClient.invalidateQueries({ queryKey: ENTITY_QUERY_KEY })` inside onSettled (not onSuccess), because onSettled fires on both success and error, ensuring the cache is always re-synced with the server even when the optimistic update was already rolled back by onError."
    ],
    "maxTokenEstimate": 380,
    "incompatibleWith": []
  },
  {
    "id": "multistep-form-session-persist",
    "triggerDescription": "Inject this pattern when the user needs a multi-step form where each step validates only its own fields before advancing, the accumulated form state survives a browser refresh via sessionStorage, and the entire form data is collected into one typed object for final submission.",
    "dependencies": [
      "react-hook-form",
      "@hookform/resolvers",
      "zod"
    ],
    "codeContext": "import { useState, useEffect, useRef } from 'react';\nimport { useForm, UseFormReturn } from 'react-hook-form';\nimport { zodResolver } from '@hookform/resolvers/zod';\nimport { z } from 'zod';\n\nconst Step0Schema = z.object({ name: z.string().min(1, 'Name is required') });\nconst Step1Schema = z.object({ email: z.string().email('Invalid email') });\nconst Step2Schema = z.object({ plan: z.enum(['free', 'pro']) });\n\nconst EntitySchema = Step0Schema.merge(Step1Schema).merge(Step2Schema);\ntype EntityFormData = z.infer<typeof EntitySchema>;\n\nconst STEP_SCHEMAS = [Step0Schema, Step1Schema, Step2Schema];\ntype StepIndex = 0 | 1 | 2;\nconst STORAGE_KEY = 'entity-form-draft';\n\nconst STEP_FIELDS: Record<StepIndex, (keyof EntityFormData)[]> = {\n  0: ['name'],\n  1: ['email'],\n  2: ['plan'],\n};\n\nexport function useEntityMultiStepForm(onComplete: (data: EntityFormData) => void) {\n  const [step, setStep] = useState<StepIndex>(0);\n  const stepRef = useRef(step);\n  useEffect(() => { stepRef.current = step; }, [step]);\n\n  const persisted = typeof window !== 'undefined'\n    ? JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null')\n    : null;\n\n  const form = useForm<EntityFormData>({\n    resolver: zodResolver(EntitySchema),\n    defaultValues: persisted ?? { name: '', email: '', plan: 'free' },\n    mode: 'onTouched',\n  });\n\n  useEffect(() => {\n    const subscription = form.watch((values) => {\n      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(values));\n    });\n    return () => subscription.unsubscribe();\n  }, [form]);\n\n  const next = async () => {\n    const currentStep = stepRef.current;\n    const fields = STEP_FIELDS[currentStep];\n    const valid = await form.trigger(fields, { shouldFocus: true });\n    if (!valid) return;\n    if (currentStep === 2) {\n      const data = form.getValues() as EntityFormData;\n      sessionStorage.removeItem(STORAGE_KEY);\n      onComplete(data);\n      return;\n    }\n    setStep((s) => (s + 1) as StepIndex);\n  };\n\n  const back = () => setStep((s) => Math.max(0, s - 1) as StepIndex);\n\n  return { form, step, next, back };\n}",
    "rules": [
      "Use `zodResolver(EntitySchema)` with the full merged schema on useForm initialization and rely exclusively on `form.trigger(STEP_FIELDS[step], { shouldFocus: true })` for per-step validation — do not swap the resolver between steps, as useForm does not reinitialize after mount and changing the resolver prop has no effect.",
      "Subscribe to `form.watch((values) => sessionStorage.setItem(STORAGE_KEY, JSON.stringify(values)))` inside a useEffect and call `subscription.unsubscribe()` in the cleanup function so every field change is persisted to sessionStorage without creating memory leaks across re-renders.",
      "Call `await form.trigger(STEP_FIELDS[step])` inside the next function to validate only the fields belonging to the current step before advancing, so errors from later steps never surface prematurely and { shouldFocus: true } auto-scrolls to the first invalid field."
    ],
    "maxTokenEstimate": 450,
    "incompatibleWith": []
  },
  {
    "id": "framer-motion-hero-entrance",
    "triggerDescription": "Inject this pattern when the user asks for entrance animations, fade-in, slide-up, scroll reveals, hover micro-interactions, animated heroes, or any high-fidelity motion. framer-motion is fully available in the preview runtime (vendored in the preview runtime) and is the preferred tool over CSS transitions for orchestrated or interactive animation.",
    "dependencies": [
      "framer-motion"
    ],
    "codeContext": "import { motion } from 'framer-motion';\n\n// Ejemplo de ORQUESTACIÓN (no de diseño): colores y tipo salen de los tokens del proyecto; la composición la fija la dirección de arte.\nexport const Hero = () => {\n  return (\n    <section className=\"relative flex min-h-[80vh] flex-col justify-end gap-6 bg-background px-6 pb-16 pt-32 text-foreground md:px-12\">\n      <motion.h1\n        className=\"max-w-3xl text-5xl font-semibold tracking-tight sm:text-6xl\"\n        initial={{ opacity: 0, y: 12 }}\n        animate={{ opacity: 1, y: 0 }}\n        transition={{ duration: 0.5, ease: 'easeOut' }}\n      >\n        {headline}\n      </motion.h1>\n      <motion.p\n        className=\"max-w-xl text-lg text-muted-foreground\"\n        initial={{ opacity: 0, y: 12 }}\n        animate={{ opacity: 1, y: 0 }}\n        transition={{ duration: 0.5, ease: 'easeOut', delay: 0.12 }}\n      >\n        {subtitle}\n      </motion.p>\n    </section>\n  );\n};",
    "rules": [
      "FIRST compose the template's motion primitives: import { FadeIn, StaggerChildren } from '@/components/motion' and wrap content in <FadeIn direction=\"up\" delay={0.1}> for standard entrance/scroll reveals (grouping sequential items in <StaggerChildren>). They are viewport-triggered and respect prefers-reduced-motion. Do NOT hand-write initial/whileInView variants for a plain reveal — compose the primitive.",
      "Drop to raw framer-motion (import { motion } from 'framer-motion') ONLY for motion the primitives do not cover: bespoke hero orchestration, AnimatePresence exit transitions, drag, or layout animations. framer-motion is vendored in the preview — never fall back to CSS transitions or requestAnimationFrame when the user asks for animation by name.",
      "Use initial/animate for entrance, whileHover/whileTap for interaction, AnimatePresence for exit; keep entrance durations 0.4–0.8s with ease-out."
    ],
    "maxTokenEstimate": 420,
    "incompatibleWith": []
  },
  {
    "id": "nebu-roles-has-role",
    "triggerDescription": "Inject this pattern whenever the project has an admin panel, a client panel or more than one kind of user: how to write the tables and policies that use has_role().",
    "dependencies": [],
    "codeContext": "-- supabase/migrations/<timestamp>_<name>.sql — tables for the admin panel.\n-- The tables public.roles and public.user_roles and the function public.has_role(_user_id uuid, _role text)\n-- are ALREADY installed by Wyrd (module migrations 20000101000000_wyrd_accounts*.sql). NEVER create, alter or redefine them.\n-- Only the roles 'admin' and 'cliente' exist: any other role in has_role removes the policy.\n\n-- Every admin-panel table: only admins read and write.\ncreate table public.clientes (\n  id uuid primary key default gen_random_uuid(),\n  user_id uuid references auth.users(id) on delete set null,\n  nombre text not null,\n  email text,\n  telefono text,\n  created_at timestamptz not null default now()\n);\nalter table public.clientes enable row level security;\ncreate policy \"admins manage clientes\" on public.clientes\n  for all to authenticated\n  using (public.has_role(auth.uid(), 'admin'))\n  with check (public.has_role(auth.uid(), 'admin'));",
    "rules": [
      "Roles live in the tables roles and user_roles (never a role column on profiles/users), which Wyrd installs and writes — never create them, never insert into them, never define has_role() yourself. Only 'admin' and 'cliente' exist for now: do not plan other roles and never write ALTER TYPE.",
      "Every table that a protected page reads or writes needs RLS with the SAME role rule as the page: admin panel tables use public.has_role(auth.uid(), 'admin'). The browser guard only hides screens; anyone can call the database directly.",
      "Every admin-panel table: \"for all to authenticated using (public.has_role(auth.uid(), 'admin')) with check (same)\". Never \"using (true)\". Roles are assigned by Wyrd (Settings → Database → Roles) or by the admin Edge Function (nebu-admin-user-management), never by the browser."
    ],
    "maxTokenEstimate": 330,
    "incompatibleWith": []
  },
  {
    "id": "nebu-client-owned-rows",
    "triggerDescription": "Inject this pattern when logged-in clients have their own panel to see their orders, appointments, documents or payments.",
    "dependencies": [],
    "codeContext": "-- Client panel: a logged-in client sees ONLY their own data.\n-- WYRD writes the policies that let each client read their own rows (wyrd_cliente_<table>_leer_propias) for every table src/pages/cliente/ reads. NEVER write them, nor helpers like cliente_de().\n-- A client table must reach the user: user_id uuid references auth.users(id), or cliente_id uuid references public.clientes(id) (clientes.user_id references auth.users(id)).\ncreate table public.pedidos (\n  id uuid primary key default gen_random_uuid(),\n  cliente_id uuid not null references public.clientes(id) on delete cascade,\n  total numeric(10,2) not null,\n  estado text not null default 'pendiente' check (estado in ('pendiente', 'pagado', 'cancelado'))\n);\nalter table public.pedidos enable row level security;\ncreate policy \"admins manage pedidos\" on public.pedidos\n  for all to authenticated\n  using (public.has_role(auth.uid(), 'admin'))\n  with check (public.has_role(auth.uid(), 'admin'));\n-- Client actions are functions (clients get NO update/delete policy):\ncreate or replace function public.cancelar_pedido(_id uuid)\nreturns void language sql security definer set search_path = public\nas $$\n  update public.pedidos set estado = 'cancelado'\n  where id = _id and estado = 'pendiente'\n    and cliente_id in (select id from public.clientes where user_id = auth.uid())\n$$;\n-- Browser: supabase.rpc('cancelar_pedido', { _id })",
    "rules": [
      "Wyrd writes the own-row policies (wyrd_cliente_<table>_leer_propias) for every table src/pages/cliente/ reads: never write a policy comparing auth.uid() or a helper like cliente_de(). A client table must reach the user: user_id -> auth.users, or cliente_id -> clientes (clientes.user_id -> auth.users).",
      "Keep the admin policy alongside. Clients NEVER get an UPDATE/DELETE policy (RLS cannot limit columns): each client action is a SECURITY DEFINER function that checks the owner through clientes.user_id = auth.uid() and the status, called via supabase.rpc.",
      "Browser .eq() filters are UX only; RLS already returns only the client's rows. A client with no rows sees an empty state: \"Aún no tienes reservas.\""
    ],
    "maxTokenEstimate": 640,
    "incompatibleWith": []
  },
  {
    "id": "nebu-public-form-safe",
    "triggerDescription": "Inject this pattern when visitors without login submit something (contact form, quote request, booking request, review, survey) that the admin later reviews, only when it saves to ONE table; otherwise use nebu-public-form-function.",
    "dependencies": [],
    "codeContext": "-- MIGRATION: visitors may INSERT, never read, never choose the status.\ncreate table public.solicitudes (\n  id uuid primary key default gen_random_uuid(),\n  nombre text not null,\n  email text not null,\n  mensaje text not null,\n  estado text not null default 'nuevo' check (estado in ('nuevo','revisada')),\n  created_at timestamptz not null default now()\n);\nalter table public.solicitudes enable row level security;\n\ncreate policy \"visitors send solicitudes\" on public.solicitudes\n  for insert to anon, authenticated\n  with check (\n    estado = 'nuevo'\n    and length(nombre) between 1 and 120\n    and length(mensaje) between 1 and 2000\n    and email ~* '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'\n  );\n\ncreate policy \"admins manage solicitudes\" on public.solicitudes\n  for all to authenticated\n  using (public.has_role(auth.uid(), 'admin'))\n  with check (public.has_role(auth.uid(), 'admin'));\n\n// src/components/ContactForm.tsx (react-hook-form + zod, same limits as SQL)\nimport { supabase } from '@/lib/supabase';\n\nasync function enviar(values: { nombre: string; email: string; mensaje: string }) {\n  if (!supabase) return 'El formulario funciona en el sitio publicado.';\n  // NO .select() after insert: visitors have no read policy, it would fail.\n  // NO estado/status field: the database default sets it.\n  const { error } = await supabase.from('solicitudes').insert(values);\n  return error ? 'No se pudo enviar. Intenta de nuevo.' : null;\n}",
    "rules": [
      "Direct insert ONLY for ONE table with no required column pointing to a table visitors cannot write (cliente_id) and no server-computed value (total, price, discount, availability); otherwise use nebu-public-form-function. Visitors get INSERT only, with a WITH CHECK that pins the status (estado = 'nuevo') and limits lengths — never \"with check (true)\", never a public SELECT on that table.",
      "The browser never sends status/approved/role and never calls .select() after the insert (visitors cannot read rows).",
      "Admins moderate through has_role('admin') policies; emails or API calls go in an Edge Function."
    ],
    "maxTokenEstimate": 500,
    "incompatibleWith": []
  },
  {
    "id": "nebu-public-form-function",
    "triggerDescription": "Inject this pattern when a public form (booking, quote, enrollment) must save to SEVERAL tables, has a required key to a table visitors cannot write, or needs values only the server may compute (total, price, discount, availability).",
    "dependencies": [],
    "codeContext": "-- MIGRATION: a public form that writes to SEVERAL tables (or needs values only the server may set) goes through ONE function.\n-- Visitors get NO policy on these tables: they can only call the function.\ncreate table public.clientes (\n  id uuid primary key default gen_random_uuid(),\n  user_id uuid references auth.users(id),\n  nombre text not null,\n  email text not null,\n  telefono text,\n  created_at timestamptz not null default now(),\n  constraint clientes_user_id_key unique (user_id)\n);\n-- REQUIRED: ONE ficha without account per normalized email. A ficha WITH an account is never matched by email.\ncreate unique index clientes_email_sin_cuenta on public.clientes (lower(trim(email))) where user_id is null;\ncreate table public.reservas (\n  id uuid primary key default gen_random_uuid(),\n  cliente_id uuid not null references public.clientes(id) on delete cascade,\n  clase text not null,\n  fecha date not null,\n  hora time not null,\n  estado text not null default 'pendiente' check (estado in ('pendiente','revisada')),\n  notas text,\n  created_at timestamptz not null default now()\n);\nalter table public.clientes enable row level security;\nalter table public.reservas enable row level security;\n\ncreate policy \"admins manage clientes\" on public.clientes\n  for all to authenticated\n  using (public.has_role(auth.uid(), 'admin'))\n  with check (public.has_role(auth.uid(), 'admin'));\ncreate policy \"admins manage reservas\" on public.reservas\n  for all to authenticated\n  using (public.has_role(auth.uid(), 'admin'))\n  with check (public.has_role(auth.uid(), 'admin'));\n\ncreate or replace function public.crear_reserva(\n  _nombre text, _email text, _telefono text, _clase text, _fecha date, _hora time, _notas text\n)\nreturns uuid\nlanguage plpgsql\nsecurity definer\nset search_path = public\nas $$\ndeclare _cliente uuid; _id uuid;\nbegin\n  if length(trim(_nombre)) not between 1 and 120\n     or trim(_email) !~* '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$'\n     or length(trim(_clase)) not between 1 and 120\n     or _fecha is null or _hora is null then\n    raise exception 'datos inválidos';\n  end if;\n  if auth.uid() is not null then -- signed in: the ficha of THIS account (created if missing), never an email match\n    select id into _cliente from public.clientes where user_id = auth.uid();\n    if _cliente is null then\n      insert into public.clientes (user_id, nombre, email, telefono)\n        values (auth.uid(), trim(_nombre), lower(trim(_email)), nullif(left(trim(_telefono), 40), ''))\n        on conflict (user_id) do nothing;\n      select id into _cliente from public.clientes where user_id = auth.uid();\n    end if;\n  else -- visitor: the ficha without account of that email\n    insert into public.clientes (nombre, email, telefono)\n      values (trim(_nombre), lower(trim(_email)), nullif(left(trim(_telefono), 40), ''))\n      on conflict (lower(trim(email))) where user_id is null do nothing;\n    select id into _cliente from public.clientes where lower(trim(email)) = lower(trim(_email)) and user_id is null;\n  end if;\n  insert into public.reservas (cliente_id, clase, fecha, hora, notas)\n    values (_cliente, trim(_clase), _fecha, _hora, nullif(left(_notas, 500), ''))\n    returning id into _id;\n  return _id; -- only the new id: never rows\nend;\n$$;\nrevoke all on function public.crear_reserva(text, text, text, text, date, time, text) from public;\ngrant execute on function public.crear_reserva(text, text, text, text, date, time, text) to anon, authenticated;\n\n// src/components/ReservaForm.tsx — the browser sends ONLY what the visitor typed, with the function's exact parameter names\nimport { supabase } from '@/lib/supabase';\n\nasync function enviar(v: { nombre: string; email: string; telefono: string; clase: string; fecha: string; hora: string; notas: string }) {\n  if (!supabase) return 'El formulario funciona en el sitio publicado.';\n  // NO estado/total/precio: the database sets them. NO .select() afterwards: visitors cannot read rows.\n  const { error } = await supabase.rpc('crear_reserva', {\n    _nombre: v.nombre, _email: v.email, _telefono: v.telefono, _clase: v.clase,\n    _fecha: v.fecha, _hora: v.hora, _notas: v.notas,\n  });\n  return error ? 'No se pudo enviar. Intenta de nuevo.' : null;\n}\n// The class options come from database rows. If that read FAILS: show the error and disable the submit button. If it succeeds with ZERO rows it is not an error: say there are no options yet, never the load-failure text.\n// NEVER fall back to ids from @/data: they are not database ids.",
    "rules": [
      "Use a function when the form writes to more than one table, when a required column points to a table visitors cannot write (cliente_id), or when a value must be computed by the server (total, price, discount, availability). Visitors get NO policy on those tables and the page NEVER inserts directly: it calls supabase.rpc with exactly the parameter names of the function.",
      "The function is SECURITY DEFINER with set search_path = public, no dynamic SQL (no execute), never touches user_roles, the auth schema, grants or site settings, ONLY inserts (on conflict … do nothing, then read the existing id; never update, delete or do update), validates every input and raises on invalid data, returns only the new id (uuid) or a boolean — never rows — and has execute granted to anon only on that function.",
      "Never validate business data the owner edits (class or service names) with a fixed list in the database: check the length only. The value of each <option> the form sends must be exactly what the function accepts. The client table MUST have unique (user_id) plus a partial unique index on lower(trim(email)) where user_id is null; the function uses EXACTLY on conflict (lower(trim(email))) where user_id is null do nothing for a visitor, the ficha of auth.uid() for a signed-in caller, and NEVER attaches a visitor to a ficha that already has an account. The browser sends no status/total/price (the database sets them), never calls .select() after the call, and builds its options only from database rows: on a read error it shows the error and disables the submit button, never ids from @/data."
    ],
    "maxTokenEstimate": 760,
    "incompatibleWith": []
  },
  {
    "id": "nebu-form-to-email",
    "triggerDescription": "Inject this pattern ONLY when DESIGN.md says \"Form destination: email\": a simple contact or quote form whose messages are emailed to the owner. It saves nothing in a database.",
    "dependencies": [],
    "codeContext": "// src/components/sections/ContactForm.tsx — the form posts to Wyrd, which emails the owner. NO table, NO migration, NO Edge Function, NO supabase call.\nconst FORM_URL = import.meta.env.VITE_WYRD_FORM_URL as string | undefined;\n\nasync function sendForm(fields: Record<string, string>, trap: string) {\n  if (!FORM_URL) throw new Error('not-configured');\n  const res = await fetch(FORM_URL, {\n    method: 'POST',\n    headers: { 'Content-Type': 'application/json' },\n    body: JSON.stringify({ fields, website: trap }),\n  });\n  if (!res.ok) throw new Error('send-failed');\n}\n// On submit: await sendForm({ nombre, correo, mensaje }, honeypotValue) inside try/catch.\n// Show the thank-you message ONLY after sendForm resolves. On error show an honest message (\"No pudimos enviar tu mensaje, inténtalo de nuevo\") and keep what the visitor typed.\n// Honeypot: <input name=\"website\" tabIndex={-1} autoComplete=\"off\" aria-hidden=\"true\" className=\"hidden\" /> — its value goes in `website`.",
    "rules": [
      "The form sends with fetch to import.meta.env.VITE_WYRD_FORM_URL, body {fields: {<readable name>: <text>}, website: <honeypot>}. Field keys are the labels the owner should read in the email (nombre, correo, teléfono, mensaje); the visitor's email field MUST have 'correo' or 'email' in its key so replies reach them.",
      "Never write a migration, a table, an Edge Function or a supabase call for this form, and never fake the send with setTimeout. Success is shown only when the response is ok; when VITE_WYRD_FORM_URL is undefined (editor preview) show the form normally and, on submit, say the send works once the site is published.",
      "Include the hidden honeypot input named website. Validate required fields in the browser before sending; never ask for more fields than the owner needs."
    ],
    "maxTokenEstimate": 330,
    "incompatibleWith": [
      "nebu-public-form-safe",
      "nebu-public-form-function"
    ]
  },
  {
    "id": "nebu-google-booking",
    "triggerDescription": "Inject this pattern when the request asks to book or schedule calls/appointments with the business owner (agenda de llamadas, book a call) or to let visitors upload a file. The owner's connected Google does the work through Wyrd; the site saves nothing itself.",
    "dependencies": [],
    "codeContext": "// src/components/sections/BookCall.tsx — the site talks ONLY to Wyrd (the owner's Google Calendar, Gmail and Drive are used server-side). NO table, NO migration, NO Edge Function, NO supabase call.\nconst SITE_URL = import.meta.env.VITE_WYRD_SITE_URL as string | undefined;\n\nasync function bookCall(v: { name: string; email: string; topic: string; startIso: string; durationMin: number }, trap: string) {\n  if (!SITE_URL) throw new Error('not-configured');\n  const res = await fetch(`${SITE_URL}/booking`, {\n    method: 'POST',\n    headers: { 'Content-Type': 'application/json' },\n    body: JSON.stringify({ ...v, website: trap }),\n  });\n  if (res.status === 503) throw new Error('not-configured'); // the owner has not connected Google yet\n  if (res.status === 409) throw new Error('slot-busy'); // someone took that hour a moment ago\n  if (!res.ok) throw new Error('send-failed');\n  return (await res.json()) as { meetUrl: string; mailSent: boolean };\n}\n// File upload (optional): POST `${SITE_URL}/upload` with {mimeType, data: <base64 without the data: prefix>, website: trap}. Allowed: pdf, png, jpeg, txt, max 3 MB.\n// startIso is a full ISO date (new Date(`${day}T${hour}:00`).toISOString()), at least 30 minutes ahead; durationMin is 15, 30, 45 or 60.\n// Honeypot: <input name=\"website\" tabIndex={-1} autoComplete=\"off\" aria-hidden=\"true\" className=\"hidden\" />.",
    "rules": [
      "Booking and uploads go with fetch to import.meta.env.VITE_WYRD_SITE_URL + '/booking' or '/upload'. Never write a migration, a table, an Edge Function, a supabase call or a Google script for them, and never fake success with setTimeout.",
      "Show the confirmation (and the returned meetUrl) ONLY when the response is ok. On 503 / not-configured / undefined VITE_WYRD_SITE_URL (editor preview) say honestly that scheduling is not set up yet; never say a call was booked or an email was sent when it was not. On other errors keep what the visitor typed and offer to retry.",
      "Collect only name, email, an optional topic, the day, the hour (30-minute slots) and the length. The confirmation email is sent by Wyrd with a fixed text: the site never sends its own email text. Before showing the hours of a day, POST `${SITE_URL}/availability` with {fromIso, toIso} (the start and end of THAT day, at most 48 hours apart) and disable every slot that overlaps a returned {start, end} busy block. If it fails, say hours cannot be checked right now and do not offer slots. The booking can still answer 409 (code SLOT_BUSY): then say that hour was just taken and reload the hours."
    ],
    "maxTokenEstimate": 440,
    "incompatibleWith": [
      "nebu-public-form-safe",
      "nebu-public-form-function"
    ]
  },
  {
    "id": "nebu-form-to-whatsapp",
    "triggerDescription": "Inject this pattern ONLY when DESIGN.md says \"Form destination: whatsapp\": a simple form whose text opens the owner's WhatsApp with the message already written. It saves nothing and sends nothing by itself.",
    "dependencies": [],
    "codeContext": "// src/components/sections/ContactForm.tsx — on submit, open WhatsApp with the message ready. NO table, NO migration, NO Edge Function.\nconst WHATSAPP_NUMBER = '<digits only, with country code, from the business data>';\n\nfunction openWhatsApp(fields: Record<string, string>) {\n  const text = Object.entries(fields).filter(([, v]) => v.trim()).map(([k, v]) => `${k}: ${v.trim()}`).join('\n');\n  window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');\n}",
    "rules": [
      "The number comes ONLY from the real business WhatsApp in the brief or business data (digits with country code). If there is none, never invent one: show the form's button disabled with a short note that the number is pending.",
      "Be honest: the button says it opens WhatsApp (\"Enviar por WhatsApp\"), because the visitor still has to press send there. Never claim the message was sent.",
      "Never write a migration, a table, an Edge Function or a supabase call for this form."
    ],
    "maxTokenEstimate": 260,
    "incompatibleWith": [
      "nebu-public-form-safe",
      "nebu-public-form-function"
    ]
  },
  {
    "id": "nebu-admin-user-management",
    "triggerDescription": "Inject this pattern when the admin creates accounts for staff or clients, or assigns roles, from the admin panel.",
    "dependencies": [],
    "codeContext": "// supabase/functions/admin-users/index.ts — create accounts + assign roles.\nimport { createClient } from 'npm:@supabase/supabase-js@2';\nimport { z } from 'npm:zod@3';\n\nconst cors = {\n  'Access-Control-Allow-Origin': '*',\n  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',\n};\nconst json = (status: number, body: unknown) =>\n  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });\n\nconst Body = z.object({\n  email: z.string().email(),\n  password: z.string().min(8),\n  role: z.enum(['admin', 'cliente']),\n  cliente_id: z.string().uuid().optional(),\n});\n\nDeno.serve(async (req) => {\n  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });\n  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);\n\n  // 1) WHO is calling? Verify the token — never trust ids sent by the browser.\n  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');\n  const { data: caller } = await admin.auth.getUser(token);\n  if (!caller?.user) return json(401, { error: 'Sesión inválida' });\n  // 2) Are they admin? Same has_role() the RLS policies use.\n  const { data: isAdmin } = await admin.rpc('has_role', { _user_id: caller.user.id, _role: 'admin' });\n  if (!isAdmin) return json(403, { error: 'Solo administradores' });\n\n  const parsed = Body.safeParse(await req.json().catch(() => null));\n  if (!parsed.success) return json(400, { error: 'Datos inválidos' });\n  const { email, password, role, cliente_id } = parsed.data;\n\n  const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });\n  if (error || !created.user) return json(400, { error: error?.message ?? 'No se pudo crear' });\n\n  const { error: roleErr } = await admin.from('user_roles').insert({ user_id: created.user.id, role });\n  const { error: linkErr } = cliente_id\n    ? await admin.from('clientes').update({ user_id: created.user.id }).eq('id', cliente_id)\n    : { error: null };\n  if (roleErr || linkErr) {\n    await admin.auth.admin.deleteUser(created.user.id); // undo: no half-created accounts\n    return json(500, { error: 'No se pudo asignar el rol' });\n  }\n  return json(200, { ok: true, user_id: created.user.id });\n});\n\n// Browser (admin panel): const { data, error } = await supabase.functions.invoke('admin-users', { body: form });",
    "rules": [
      "Verify the caller FIRST: auth.getUser(token) from the Authorization header, then rpc has_role(caller, 'admin'); reply 401/403 otherwise. Never trust a user id or role sent in the body.",
      "Validate the body with zod; create the user with auth.admin.createUser, insert into user_roles, and delete the new user if any later step fails (no half-created accounts).",
      "Imports only with npm: specifiers; the browser calls supabase.functions.invoke('admin-users', { body })."
    ],
    "maxTokenEstimate": 746,
    "incompatibleWith": []
  },
  {
    "id": "nebu-server-priced-order",
    "triggerDescription": "Inject this pattern when an order, booking with deposit or payment is created: the server reads real prices and computes the total before any payment provider is called.",
    "dependencies": [],
    "codeContext": "// supabase/functions/create-order/index.ts — the SERVER computes the total.\n// The browser sends only product ids and quantities; prices it sends are ignored.\nimport { createClient } from 'npm:@supabase/supabase-js@2';\nimport { z } from 'npm:zod@3';\n\nconst cors = {\n  'Access-Control-Allow-Origin': '*',\n  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',\n};\nconst json = (status: number, body: unknown) =>\n  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });\n\nconst Body = z.object({\n  items: z.array(z.object({ product_id: z.string().uuid(), qty: z.number().int().min(1).max(50) })).min(1).max(50),\n});\n\nDeno.serve(async (req) => {\n  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });\n  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);\n\n  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');\n  const { data: caller } = await admin.auth.getUser(token);\n  if (!caller?.user) return json(401, { error: 'Inicia sesión para comprar' });\n\n  const parsed = Body.safeParse(await req.json().catch(() => null));\n  if (!parsed.success) return json(400, { error: 'Carrito inválido' });\n\n  const ids = parsed.data.items.map((i) => i.product_id);\n  const { data: products } = await admin.from('products').select('id, precio, activo').in('id', ids);\n  const priceOf = new Map((products ?? []).filter((p) => p.activo).map((p) => [p.id, Number(p.precio)]));\n  if (priceOf.size !== new Set(ids).size) return json(400, { error: 'Algún producto ya no está disponible' });\n\n  const total = parsed.data.items.reduce((sum, i) => sum + priceOf.get(i.product_id)! * i.qty, 0);\n  const { data: order, error } = await admin\n    .from('orders')\n    .insert({ user_id: caller.user.id, items: parsed.data.items, total, estado: 'pendiente' })\n    .select('id')\n    .single();\n  if (error) return json(500, { error: 'No se pudo crear el pedido' });\n\n  // Payment provider goes HERE, with the server total, e.g. MercadoPago:\n  // const mpToken = Deno.env.get('MERCADOPAGO_ACCESS_TOKEN');\n  // if (!mpToken) return json(500, { error: 'Falta MERCADOPAGO_ACCESS_TOKEN' });\n  return json(200, { order_id: order.id, total });\n});",
    "rules": [
      "The request carries only ids and quantities (validated with zod); prices, discounts, shipping and the total are computed from database rows in the Edge Function.",
      "Verify the buyer with auth.getUser(token); insert the order with estado = 'pendiente' from the server; reject inactive or unknown products.",
      "Payment providers (MercadoPago, Stripe) are called from the server with the server total and their key from Deno.env.get; never from the browser."
    ],
    "maxTokenEstimate": 726,
    "incompatibleWith": []
  },
  {
    "id": "nebu-password-recovery",
    "triggerDescription": "Inject this pattern whenever the site has a login: it explains what Wyrd already provides for \"forgot password\" and /reset-password.",
    "dependencies": [],
    "codeContext": "// Wyrd's accounts module already provides the whole password-recovery flow — write NOTHING for it:\n//   - the \"¿Olvidaste tu contraseña?\" option inside the login form (src/modules/accounts/LoginForm.tsx),\n//     which sends the email with redirectTo = window.location.origin + '/reset-password',\n//   - the public /reset-password page (src/modules/accounts/ResetPassword.tsx): validates the length,\n//     calls auth.updateUser({ password }), signs out and goes to /login.\n// From your pages just link to the sign-in page:\nimport { Link } from 'react-router-dom';\n\nexport function SignInLink() {\n  return <Link to=\"/login\">Iniciar sesión</Link>;\n}",
    "rules": [
      "NEVER create a ResetPassword page, a forgot-password form or a /reset-password route: Wyrd installs and routes them (src/modules/accounts).",
      "/login and /reset-password are public routes owned by Wyrd; link to them with <Link to=\"/login\">, never recreate them.",
      "Password recovery needs the published site (sessions do not exist in the editor preview); do not add workarounds for the preview."
    ],
    "maxTokenEstimate": 220,
    "incompatibleWith": []
  },
  {
    "id": "nebu-audit-log",
    "triggerDescription": "Inject this pattern when the admin panel needs a history of who created, changed or deleted records.",
    "dependencies": [],
    "codeContext": "-- Who did what in the admin panel. Written by the DATABASE (trigger), so the\n-- browser can neither skip it nor fake the author.\ncreate table public.log_auditoria (\n  id bigint generated always as identity primary key,\n  actor_id uuid,\n  tabla text not null,\n  accion text not null,\n  registro_id uuid,\n  antes jsonb,\n  despues jsonb,\n  created_at timestamptz not null default now()\n);\nalter table public.log_auditoria enable row level security;\n\n-- Admins read; nobody writes from the browser (no insert/update/delete policy).\ncreate policy \"admins read auditoria\" on public.log_auditoria\n  for select to authenticated using (public.has_role(auth.uid(), 'admin'));\n\ncreate or replace function public.registrar_auditoria()\nreturns trigger\nlanguage plpgsql security definer set search_path = public\nas $$\nbegin\n  insert into public.log_auditoria (actor_id, tabla, accion, registro_id, antes, despues)\n  values (\n    auth.uid(),\n    tg_table_name,\n    tg_op,\n    case when tg_op = 'DELETE' then old.id else new.id end,\n    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,\n    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end\n  );\n  return coalesce(new, old);\nend;\n$$;\n\n-- One line per audited table:\ncreate trigger auditoria_clientes\n  after insert or update or delete on public.clientes\n  for each row execute function public.registrar_auditoria();",
    "rules": [
      "The log is written by a SECURITY DEFINER trigger with auth.uid() as the actor — the browser never inserts audit rows.",
      "Only admins can read it (has_role select policy); no insert/update/delete policies at all.",
      "Add one trigger per audited table; show the log in the panel as a read-only, newest-first list."
    ],
    "maxTokenEstimate": 445,
    "incompatibleWith": []
  },
  {
    "id": "nebu-private-files",
    "triggerDescription": "Inject this pattern when users upload or download private files (contracts, receipts, medical or personal documents, reports).",
    "dependencies": [],
    "codeContext": "-- MIGRATION: private bucket; each client uses a folder named with their user id.\ninsert into storage.buckets (id, name, public) values ('documentos', 'documentos', false)\n  on conflict (id) do nothing;\n\ncreate policy \"cliente uploads to own folder\" on storage.objects\n  for insert to authenticated\n  with check (bucket_id = 'documentos' and (storage.foldername(name))[1] = auth.uid()::text);\n\ncreate policy \"cliente reads own folder\" on storage.objects\n  for select to authenticated\n  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = auth.uid()::text);\n\ncreate policy \"admins manage documentos\" on storage.objects\n  for all to authenticated\n  using (bucket_id = 'documentos' and public.has_role(auth.uid(), 'admin'))\n  with check (bucket_id = 'documentos' and public.has_role(auth.uid(), 'admin'));\n\n// src/lib/documentos.ts — never getPublicUrl on a private bucket.\nimport { supabase } from '@/lib/supabase';\n\nexport async function subirDocumento(userId: string, file: File) {\n  if (!supabase) return { error: 'Funciona en el sitio publicado.' };\n  const path = userId + '/' + Date.now() + '-' + file.name.replace(/[^a-zA-Z0-9._-]/g, '_');\n  const { error } = await supabase.storage.from('documentos').upload(path, file);\n  return error ? { error: error.message } : { path };\n}\n\n// Short-lived link (10 min) every time it is shown; do not store it.\nexport async function enlaceTemporal(path: string) {\n  if (!supabase) return null;\n  const { data } = await supabase.storage.from('documentos').createSignedUrl(path, 600);\n  return data?.signedUrl ?? null;\n}",
    "rules": [
      "Private bucket (public = false); each user writes and reads only the folder named with their auth.uid(); admins via has_role.",
      "Never use getPublicUrl for these files; create a short-lived createSignedUrl each time a file is shown and do not store it.",
      "Sanitize file names before upload and keep the storage path (not the URL) in the database."
    ],
    "maxTokenEstimate": 511,
    "incompatibleWith": []
  }
];

/**
 * Bloqueados (2026-10-12, revisión contra 5 proyectos reales de Nebu): ni el
 * clasificador los ve, ni se entregan, ni se copian a forge_patterns. Los 9
 * que chocaban con la plantilla se reescribieron en P4b (con 8 nuevos de
 * Nebu); quedan retirados los que Nebu no usa. RAG espera a la capacidad de
 * crear agentes de IA dentro de los sitios: se reescribe entonces.
 */
export const BLOCKED_PATTERN_IDS: ReadonlySet<string> = new Set([
  'shopify-storefront-cart-flow',
  'supabase-pgvector-rag-storage',
]);

/** Los patrones en uso: la lista menos los bloqueados. */
export const ACTIVE_PATTERNS: InjectionPattern[] = PATTERN_DATA.filter(
  pattern => !BLOCKED_PATTERN_IDS.has(pattern.id)
);

export const PATTERN_REGISTRY: Map<string, InjectionPattern> = new Map(
  ACTIVE_PATTERNS.map(pattern => [pattern.id, pattern])
);

export const PATTERN_SUMMARY: string = ACTIVE_PATTERNS
  .map(pattern => `[${pattern.id}]: ${pattern.triggerDescription}`)
  .join('\n');
