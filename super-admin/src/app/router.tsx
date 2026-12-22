import { createBrowserRouter } from 'react-router';
import { features } from './features';
import { createAppRoutes } from './routes';

export const router = createBrowserRouter(createAppRoutes(features, { includeGallery: import.meta.env.DEV }));
