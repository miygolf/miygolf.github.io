import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router-dom'
import AppShell from './components/AppShell'
import { CoachGate } from './components/Pro'
import { Spinner } from './components/ui'
import Home from './pages/Home'
import NotFound from './pages/NotFound'
import Oops from './pages/Oops'

type Page = { default: React.ComponentType }
/** Each screen is its own file, fetched when first opened. The service worker keeps all of them for offline use. */
const page = (path: string, load: () => Promise<Page>): RouteObject => ({ path, errorElement: <Oops />, lazy: async () => ({ Component: (await load()).default }) })
const pick = <K extends string>(load: Promise<Record<K, React.ComponentType>>, name: K): Promise<Page> => load.then(m => ({ default: m[name] }))
const coaching = () => import('./pages/Coaching')
const courses = () => import('./pages/Courses')
/** A coach's screen: needs NGShot Pro. */
const coachOnly = async (load: Promise<Page>): Promise<Page> => {
  const Screen = (await load).default
  return { default: () => <CoachGate><Screen /></CoachGate> }
}

const router = createBrowserRouter(
  [
    // For a smart watch: its own small screen, without the phone's bars.
    { ...page('watch', () => import('./pages/Watch')), hydrateFallbackElement: <Spinner /> },
    {
      element: <AppShell />,
      errorElement: <Oops />,
      hydrateFallbackElement: <Spinner />,
      children: [
        { index: true, element: <Home />, errorElement: <Oops /> },
        page('gps', () => import('./pages/Gps')),
        page('scorecard', () => import('./pages/Scorecard')),
        page('round/new', () => import('./pages/RoundNew')),
        page('rounds/:id', () => import('./pages/RoundDetail')),
        page('rounds/:id/play', () => import('./pages/RoundPlay')),
        page('rounds/:id/shots', () => import('./pages/RoundShots')),
        page('courses', () => pick(courses(), 'Courses')),
        page('courses/new', () => pick(courses(), 'CourseNew')),
        page('courses/:id/map', () => import('./pages/CourseDraw')),
        page('courses/:id', () => pick(courses(), 'CourseDetail')),
        page('shots', () => import('./pages/Shots')),
        page('bag', () => import('./pages/Bag')),
        page('performance', () => import('./pages/Performance')),
        page('handicap', () => import('./pages/Handicap')),
        page('report', () => import('./pages/Report')),
        page('coaching', () => import('./pages/Coaching')),
        page('coaching/students/:id', () => coachOnly(pick(coaching(), 'CoachStudent'))),
        page('coaching/students/:id/report', () => coachOnly(pick(coaching(), 'CoachReport'))),
        page('coaching/students/:id/rounds/:rid/shots', () => coachOnly(pick(coaching(), 'CoachRoundShots'))),
        page('coaching/students/:id/progress', () => coachOnly(pick(coaching(), 'CoachProgress'))),
        page('coaching/progress', () => pick(coaching(), 'MyProgress')),
        page('coaching/bookings', () => import('./pages/Bookings')),
        page('coaching/availability', () => coachOnly(import('./pages/Availability'))),
        page('pro', () => import('./pages/Pro')),
        page('pro/buy', () => import('./pages/ProBuy')),
        page('pro/codes', () => import('./pages/ProCodes')),
        page('profile', () => import('./pages/Profile')),
        page('more', () => import('./pages/More')),
        { path: '*', element: <NotFound /> },
      ],
    },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' },
)

export default function App() {
  return <RouterProvider router={router} />
}
