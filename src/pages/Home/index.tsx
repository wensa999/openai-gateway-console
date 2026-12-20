import { AdminGate } from "@/components/home/AdminGate"

import { HomePage } from "./HomePage"
import { useHome } from "./useHome"

function HomeWithData() {
  const vm = useHome()
  return <HomePage {...vm} />
}

export default function HomeRoute() {
  return (
    <AdminGate>
      <HomeWithData />
    </AdminGate>
  )
}
