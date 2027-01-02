// Sends every message back, like a worker that looks something up.
onmessage = ({ data }) => postMessage(data);
