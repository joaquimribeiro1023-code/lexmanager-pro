try {
  for (const route of ['health', 'ready']) {
    const response = await fetch(`http://127.0.0.1:3001/api/v1/${route}`, {signal: AbortSignal.timeout(4000)});
    if (!response.ok) process.exit(1);
  }
} catch { process.exit(1); }
