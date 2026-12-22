/*
  The template every visitor starts from.

  The first time someone opens the site, this content is copied into their own
  browser. From then on they edit their copy (in Developer mode) and this file
  is only used again if they choose "Reset to template".

  Folders: { name, group?, emoji?, items }       group: 'curated' (the default) or 'public', the part
                                                of the Lessons tab it shows in
                                                emoji: shown on the folder's card, e.g. '🧠'
                                                (an image for the card is uploaded in the app)

  Item types:
    slide    { title, body, image?, notes? }   body: blank line = new paragraph,
                                                "- " = bullet, "1. " = numbered,
                                                **bold**, `code`
    youtube  { title, url, notes? }
    video    { title, url, notes? }             a direct link to an .mp4 / .webm file
                                                (uploaded recordings are added in the app)
    link     { title, url, embed?, notes? }     embed: show the page inside the site
    manim    { title, lecture, notes? }         lecture: the folder name of a lecture
                                                on the Lectures page, e.g. 'linear_regression'
    problem  { title, problem, notes? }        problem: the id of a problem in the
                                                problem bank (problems/<id>.json)
*/
window.PREP_TEMPLATE = {
  name: 'USAAIO Prep',
  folders: [
    {
      name: 'Start here',
      items: [
        {
          type: 'slide',
          title: 'How this page works',
          body: [
            'This page is yours. Whatever you change is saved in your own browser, so everyone starts from the same template and builds their own copy.',
            '',
            '- **Presenter mode** is for watching and teaching. Use ← and → to move between items, and F for full screen.',
            '- **Developer mode** is for building. Add slides, YouTube videos, recordings, web pages and Manim lectures, and sort them into folders.',
            '- **Study materials** keeps your reading list.',
            '',
            'To take your copy to another computer, open Workspace in Developer mode and export it.'
          ].join('\n')
        },
        {
          type: 'slide',
          title: 'A suggested study path',
          body: [
            '1. Python, NumPy and plotting',
            '2. Linear algebra, probability and calculus',
            '3. Classical machine learning: regression, classification, evaluation',
            '4. Neural networks and backpropagation',
            '5. Convolutional networks for images',
            '6. Transformers and language models',
            '',
            'Work through the folders roughly in this order, and practise on real datasets as you go.'
          ].join('\n')
        }
      ]
    },
    {
      name: 'Neural networks',
      items: [
        {
          type: 'youtube',
          title: 'But what is a neural network?',
          url: 'https://www.youtube.com/watch?v=aircAruvnKk',
          notes: '3Blue1Brown, Deep learning chapter 1.'
        },
        {
          type: 'youtube',
          title: 'Gradient descent, how neural networks learn',
          url: 'https://www.youtube.com/watch?v=IHZwWFHWa-w',
          notes: '3Blue1Brown, Deep learning chapter 2.'
        },
        {
          type: 'youtube',
          title: 'Backpropagation, intuitively',
          url: 'https://www.youtube.com/watch?v=Ilg3gGewQ5U',
          notes: '3Blue1Brown, Deep learning chapter 3.'
        },
        {
          type: 'youtube',
          title: 'Backpropagation calculus',
          url: 'https://www.youtube.com/watch?v=tIeHLnjs5U8',
          notes: '3Blue1Brown, Deep learning chapter 4.'
        },
        {
          type: 'youtube',
          title: 'Building micrograd',
          url: 'https://www.youtube.com/watch?v=VMj-3S1tku0',
          notes: 'Andrej Karpathy writes a tiny autograd engine from scratch. Code along in a notebook.'
        }
      ]
    },
    {
      name: 'Transformers and language models',
      items: [
        {
          type: 'youtube',
          title: 'Transformers, the tech behind LLMs',
          url: 'https://www.youtube.com/watch?v=wjZofJX0v4M',
          notes: '3Blue1Brown, Deep learning chapter 5.'
        },
        {
          type: 'youtube',
          title: 'Attention in transformers, step by step',
          url: 'https://www.youtube.com/watch?v=eMlx5fFNoYc',
          notes: '3Blue1Brown, Deep learning chapter 6.'
        },
        {
          type: 'youtube',
          title: "Let's build GPT from scratch",
          url: 'https://www.youtube.com/watch?v=kCc8FmEb1nY',
          notes: 'Andrej Karpathy builds a small GPT in PyTorch, one piece at a time.'
        }
      ]
    },
    {
      name: 'Math foundations',
      items: [
        {
          type: 'youtube',
          title: 'Vectors',
          url: 'https://www.youtube.com/watch?v=fNk_zzaMoSs',
          notes: '3Blue1Brown, Essence of linear algebra chapter 1.'
        },
        {
          type: 'link',
          title: 'Mathematics for Machine Learning',
          url: 'https://mml-book.github.io/',
          embed: true,
          notes: 'A free book on the linear algebra, calculus and probability behind machine learning.'
        }
      ]
    }
  ],
  materials: [
    {
      category: 'Official',
      title: 'USA Artificial Intelligence Olympiad',
      url: 'https://www.usaaio.org/',
      note: 'Contest information and announcements. USAAIO also selects Team USA for the international AI olympiads.'
    },
    {
      category: 'Courses',
      title: 'Neural Networks: Zero to Hero',
      url: 'https://karpathy.ai/zero-to-hero.html',
      note: 'Build neural networks from scratch in Python, all the way up to a GPT.'
    },
    {
      category: 'Courses',
      title: 'Machine Learning Crash Course',
      url: 'https://developers.google.com/machine-learning/crash-course',
      note: "Google's short, practical introduction, with interactive exercises."
    },
    {
      category: 'Courses',
      title: 'Kaggle Learn',
      url: 'https://www.kaggle.com/learn',
      note: 'Bite-sized lessons on Python, pandas and machine learning, with notebooks you can run.'
    },
    {
      category: 'Courses',
      title: 'CS231n: Deep Learning for Computer Vision',
      url: 'https://cs231n.github.io/',
      note: "Stanford's course notes on neural networks and convolutional networks."
    },
    {
      category: 'Courses',
      title: 'CS229: Machine Learning',
      url: 'https://cs229.stanford.edu/',
      note: "Stanford's machine learning course."
    },
    {
      category: 'Courses',
      title: 'Hugging Face LLM Course',
      url: 'https://huggingface.co/learn/llm-course',
      note: 'Transformers, tokenizers and fine-tuning with the Hugging Face libraries.'
    },
    {
      category: 'Books',
      title: 'Dive into Deep Learning',
      url: 'https://d2l.ai/',
      note: 'A free, interactive book. Every chapter comes with code you can run.'
    },
    {
      category: 'Books',
      title: 'Mathematics for Machine Learning',
      url: 'https://mml-book.github.io/',
      note: 'The linear algebra, calculus and probability you need, in one free book.'
    },
    {
      category: 'Documentation',
      title: 'NumPy: the absolute basics',
      url: 'https://numpy.org/doc/stable/user/absolute_beginners.html',
      note: 'Arrays, indexing and broadcasting. Worth knowing cold.'
    },
    {
      category: 'Documentation',
      title: 'scikit-learn User Guide',
      url: 'https://scikit-learn.org/stable/user_guide.html',
      note: 'Every classical model and evaluation tool, with short explanations.'
    },
    {
      category: 'Documentation',
      title: 'PyTorch Tutorials',
      url: 'https://docs.pytorch.org/tutorials/',
      note: 'Start with "Learn the Basics", then build and train your own models.'
    },
    {
      category: 'Visual explanations',
      title: '3Blue1Brown: Neural networks',
      url: 'https://www.3blue1brown.com/topics/neural-networks',
      note: 'The full animated series on deep learning.'
    },
    {
      category: 'Visual explanations',
      title: '3Blue1Brown: Essence of linear algebra',
      url: 'https://www.3blue1brown.com/topics/linear-algebra',
      note: 'Linear algebra as geometry: vectors, matrices, determinants, eigenvectors.'
    },
    {
      category: 'Visual explanations',
      title: 'Manim Community',
      url: 'https://docs.manim.community/',
      note: 'The open-source animation library, if you want to make math animations of your own.'
    }
  ]
};
