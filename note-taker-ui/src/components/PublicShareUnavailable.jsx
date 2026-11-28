import React from 'react';
import { Link } from 'react-router-dom';
import '../styles/public-share-unavailable.css';

export default function PublicShareUnavailable({ children }) {
  return (
    <section className="public-share-unavailable">
      <div role="alert"><h1>{children}</h1></div>
      <Link className="public-share-unavailable__browse" to="/examples">
        Browse public examples <span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}
