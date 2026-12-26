import { AdminGate } from "@/components/home/AdminGate"
import { HomePage } from "./HomePage"
import { useHome, type Dashboard } from "./useHome"

function HomeWithData({ initial }: { initial: Dashboard | null }) {
  const vm = useHome(initial)
  return <HomePage {...vm} />
}

export default function HomeRoute() {
  return <AdminGate>{(initial) => <HomeWithData initial={initial} />}</AdminGate>
}
