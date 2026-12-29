import { gql } from '@apollo/client';

export const FIND_MINIMAL_METADATA = gql`
  query FindMinimalMetadata {
    minimalMetadata {
      collectionHashes {
        collectionName
        hash
      }
    }
  }
`;
