import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import AppShell from './components/AppShell'
import Home from './pages/Home'
import Scorecard from './pages/Scorecard'
import RoundDetail from './pages/RoundDetail'
import Profile from './pages/Profile'
import More from './pages/More'
import NotFound from './pages/NotFound'
import { Bag, Coaching, Gps, Performance, RoundNew, Shots } from './pages/Placeholders'

const router = createBrowserRouter(
  [
    {
      element: <AppShell />,
      children: [
        { index: true, element: <Home /> },
        { path: 'gps', element: <Gps /> },
        { path: 'scorecard', element: <Scorecard /> },
        { path: 'round/new', element: <RoundNew /> },
        { path: 'rounds/:id', element: <RoundDetail /> },
        { path: 'shots', element: <Shots /> },
        { path: 'bag', element: <Bag /> },
        { path: 'performance', element: <Performance /> },
        { path: 'coaching', element: <Coaching /> },
        { path: 'profile', element: <Profile /> },
        { path: 'more', element: <More /> },
        { path: '*', element: <NotFound /> },
      ],
    },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' },
)

export default function App() {
  return <RouterProvider router={router} />
}
