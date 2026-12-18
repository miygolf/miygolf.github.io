import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import AppShell from './components/AppShell'
import Home from './pages/Home'
import Scorecard from './pages/Scorecard'
import RoundDetail from './pages/RoundDetail'
import Profile from './pages/Profile'
import More from './pages/More'
import NotFound from './pages/NotFound'
import Coaching, { CoachProgress, CoachReport, CoachStudent, MyProgress } from './pages/Coaching'
import Bookings from './pages/Bookings'
import Availability from './pages/Availability'
import Report from './pages/Report'
import Performance from './pages/Performance'
import Bag from './pages/Bag'
import Shots from './pages/Shots'
import Gps from './pages/Gps'
import RoundNew from './pages/RoundNew'
import RoundPlay from './pages/RoundPlay'
import { CourseDetail, CourseNew, Courses } from './pages/Courses'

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
        { path: 'rounds/:id/play', element: <RoundPlay /> },
        { path: 'courses', element: <Courses /> },
        { path: 'courses/new', element: <CourseNew /> },
        { path: 'courses/:id', element: <CourseDetail /> },
        { path: 'shots', element: <Shots /> },
        { path: 'bag', element: <Bag /> },
        { path: 'performance', element: <Performance /> },
        { path: 'report', element: <Report /> },
        { path: 'coaching', element: <Coaching /> },
        { path: 'coaching/students/:id', element: <CoachStudent /> },
        { path: 'coaching/students/:id/report', element: <CoachReport /> },
        { path: 'coaching/students/:id/progress', element: <CoachProgress /> },
        { path: 'coaching/progress', element: <MyProgress /> },
        { path: 'coaching/bookings', element: <Bookings /> },
        { path: 'coaching/availability', element: <Availability /> },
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
