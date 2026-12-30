import { useEffect, useRef } from 'react';

export default function useDidMountEffect(effect, deps) {
    const didMount = useRef(false);

    useEffect(() => (didMount.current ? effect() : (didMount.current = true)), deps);
}
