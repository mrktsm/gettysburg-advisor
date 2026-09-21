import { USING_MOCK_BACKEND } from '../config';
import type { ChatClient } from '../types';
import { httpClient } from './httpClient';
import { mockClient } from './mockClient';

/** The backend when VITE_API_URL is set, canned replies otherwise. */
export const chatClient: ChatClient = USING_MOCK_BACKEND ? mockClient : httpClient;
