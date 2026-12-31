import { Component, lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Button, Card, PageLoader, ToastProvider } from '@/components/ui'

// Four separate bundles: website visitors never download the portals or the admin panel.
const Site = lazy(() => import('@/modules/site/Site'))
const Login = lazy(() => import('@/modules/portal/Login'))
const ClientPortal = lazy(() => import('@/modules/portal/ClientPortal'))
const AdvocatePortal = lazy(() => import('@/modules/portal/AdvocatePortal'))
const AdminApp = lazy(() => import('@/modules/admin/AdminApp'))

class ErrorBoundary extends Component {
  state = { error: null }
  static getDerivedStateFromError(error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen bg-page flex items-center justify-center p-6">
          <Card className="p-6 max-w-md w-full flex flex-col items-start gap-3">
            <p className="font-bold text-[17px]">Something went wrong</p>
            <p className="text-[13.5px] text-muted">This page ran into an unexpected error. Reload to try again.</p>
            <Button size="sm" onClick={() => window.location.reload()}>
              Reload page
            </Button>
          </Card>
        </div>
      )
    }
    return this.props.children
  }
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <ErrorBoundary>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/app/*" element={<ClientPortal />} />
              <Route path="/advocate/*" element={<AdvocatePortal />} />
              <Route path="/admin/*" element={<AdminApp />} />
              <Route path="/*" element={<Site />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </ToastProvider>
    </BrowserRouter>
  )
}
