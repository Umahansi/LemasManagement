import apiClient from '../../../shared/services/apiClient';
import type { TeamMember } from '../types';

const getTeam = async (): Promise<TeamMember[]> => {
    const response = await apiClient.get('/auth/team');
    return response.data;
};

export { getTeam };
