import { WorkflowChrome } from '@/components/layout/WorkflowChrome'

// Light-theme page: gets the persistent Mentoring header + provider. Scoped to
// screen-usage only; the other admin pages keep the dark layout.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <WorkflowChrome>{children}</WorkflowChrome>
}
