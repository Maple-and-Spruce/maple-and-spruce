import type {
  CreateArtistRequest,
  CreateArtistResponse,
  DeleteArtistRequest,
  DeleteArtistResponse,
  GetArtistRequest,
  GetArtistResponse,
  GetArtistsRequest,
  GetArtistsResponse,
  UpdateArtistRequest,
  UpdateArtistResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Consignment artists. The photo upload is still its own function. */
export const artistsApi = defineApi('artists', {
  getArtists: route<GetArtistsRequest, GetArtistsResponse>(),
  getArtist: route<GetArtistRequest, GetArtistResponse>(),
  createArtist: route<CreateArtistRequest, CreateArtistResponse>(),
  updateArtist: route<UpdateArtistRequest, UpdateArtistResponse>(),
  deleteArtist: route<DeleteArtistRequest, DeleteArtistResponse>(),
});
