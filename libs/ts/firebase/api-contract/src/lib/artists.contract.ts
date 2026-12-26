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
  UploadArtistImageRequest,
  UploadArtistImageResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Consignment artists. */
export const artistsApi = defineApi('artists', {
  getArtists: route<GetArtistsRequest, GetArtistsResponse>(),
  getArtist: route<GetArtistRequest, GetArtistResponse>(),
  createArtist: route<CreateArtistRequest, CreateArtistResponse>(),
  updateArtist: route<UpdateArtistRequest, UpdateArtistResponse>(),
  deleteArtist: route<DeleteArtistRequest, DeleteArtistResponse>(),
  uploadArtistImage: route<UploadArtistImageRequest, UploadArtistImageResponse>(),
});
