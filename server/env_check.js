const privateKey = process.env.GITHUB_PRIVATE_KEY
  ?.replace(/\\n/g, "\n")
  .trim();