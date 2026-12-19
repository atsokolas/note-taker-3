import React, { createContext, useContext } from 'react';

const TourContext = createContext(null);
export default TourContext;

export function TourButton({ source, children = 'Take a tour' }) {
  const tour = useContext(TourContext);
  if (!tour || tour.step != null) return null;
  return <button type="button" className="tour-link" onClick={() => tour.start(source)}>{children}</button>;
}
