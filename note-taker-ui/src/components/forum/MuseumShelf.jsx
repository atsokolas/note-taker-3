import React from 'react';
import { kinds, useForum } from './useForum';
import '../../styles/forum.css';

export default function MuseumShelf({ handle }) {
  const { data } = useForum('?view=museum&museum=' + encodeURIComponent(handle), true);
  if (!data?.posts.length) return null;
  return (
    <section className="forum-shelf" aria-label="Selected contributions">
      <h2>From the Forum</h2>
      {data.posts.slice(0, 3).map(post => (
        <a key={post.id} href={'/forum/' + post.id}>
          <span className="forum-label">{kinds[post.kind]} · {post.topic}</span>
          <strong>{post.title}</strong>
        </a>
      ))}
    </section>
  );
}
