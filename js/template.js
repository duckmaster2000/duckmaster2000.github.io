/*
  The lessons the Lessons and Teaching tabs start with.

  With accounts set up, everyone sees this content until a moderator changes a tab
  on the site. From then on that tab shows the moderators' copy, kept in the
  database (supabase/README.md), and changing this file no longer changes it, except
  that a new folder with a key is still added once. Without accounts, each browser
  gets its own copy the first time.

  Folders: { name, key?, group?, emoji?, items } group: 'curated' (the default) or 'public', the part
                                                of the Lessons tab it shows in
                                                emoji: shown on the folder's card, e.g. '🧠'
                                                (an image for the card is uploaded in the app)
                                                key: give a folder added to this file later a
                                                new key, and copies made before get it once
                                                (js/app.js, addTemplateFolders)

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
            'Open a folder, then use ← and → to move between its items, and F for full screen.',
            '',
            '- **Lectures** has the animated Manim lectures, with practice problems.',
            '- **Study materials** is a reading list: courses, books and documentation.',
            '- Signed in, you can add slides, YouTube videos, recordings, web pages and Manim lectures, and sort them into folders. The **Individual** tab is your own.',
            '',
            'To share a lesson with everyone, sign in: publish it in Public, or suggest it for Curated with the buttons beside them.'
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
      name: 'Lectures',
      key: 'lectures',
      emoji: '🎬',
      items: [
        {
          type: 'manim',
          title: 'Gradient Descent in Three Steps',
          lecture: 'gradient_descent_intro',
          notes: 'A short demo: a loss curve, the slope at a point, and the steps that walk downhill.'
        },
        {
          type: 'manim',
          title: 'Linear Regression and Basis Expansion',
          lecture: 'linear_regression',
          notes: 'By Cooper Sigrist. Least squares, loss surfaces and the closed form, then basis expansion, overfitting and regularization.'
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
    },
    {
      name: 'Study materials',
      key: 'study-materials',
      emoji: '📚',
      items: [
        {
          type: 'link',
          title: 'USA Artificial Intelligence Olympiad',
          url: 'https://www.usaaio.org/',
          notes: 'Official — Contest information and announcements. USAAIO also selects Team USA for the international AI olympiads.'
        },
        {
          type: 'link',
          title: 'Neural Networks: Zero to Hero',
          url: 'https://karpathy.ai/zero-to-hero.html',
          notes: 'Courses — Build neural networks from scratch in Python, all the way up to a GPT.'
        },
        {
          type: 'link',
          title: 'Machine Learning Crash Course',
          url: 'https://developers.google.com/machine-learning/crash-course',
          notes: "Courses — Google's short, practical introduction, with interactive exercises."
        },
        {
          type: 'link',
          title: 'Kaggle Learn',
          url: 'https://www.kaggle.com/learn',
          notes: 'Courses — Bite-sized lessons on Python, pandas and machine learning, with notebooks you can run.'
        },
        {
          type: 'link',
          title: 'CS231n: Deep Learning for Computer Vision',
          url: 'https://cs231n.github.io/',
          notes: "Courses — Stanford's course notes on neural networks and convolutional networks."
        },
        {
          type: 'link',
          title: 'CS229: Machine Learning',
          url: 'https://cs229.stanford.edu/',
          notes: "Courses — Stanford's machine learning course."
        },
        {
          type: 'link',
          title: 'Hugging Face LLM Course',
          url: 'https://huggingface.co/learn/llm-course',
          notes: 'Courses — Transformers, tokenizers and fine-tuning with the Hugging Face libraries.'
        },
        {
          type: 'link',
          title: 'Dive into Deep Learning',
          url: 'https://d2l.ai/',
          notes: 'Books — A free, interactive book. Every chapter comes with code you can run.'
        },
        {
          type: 'link',
          title: 'Mathematics for Machine Learning',
          url: 'https://mml-book.github.io/',
          notes: 'Books — The linear algebra, calculus and probability you need, in one free book.'
        },
        {
          type: 'link',
          title: 'NumPy: the absolute basics',
          url: 'https://numpy.org/doc/stable/user/absolute_beginners.html',
          notes: 'Documentation — Arrays, indexing and broadcasting. Worth knowing cold.'
        },
        {
          type: 'link',
          title: 'scikit-learn User Guide',
          url: 'https://scikit-learn.org/stable/user_guide.html',
          notes: 'Documentation — Every classical model and evaluation tool, with short explanations.'
        },
        {
          type: 'link',
          title: 'PyTorch Tutorials',
          url: 'https://docs.pytorch.org/tutorials/',
          notes: 'Documentation — Start with "Learn the Basics", then build and train your own models.'
        },
        {
          type: 'link',
          title: '3Blue1Brown: Neural networks',
          url: 'https://www.3blue1brown.com/topics/neural-networks',
          notes: 'Visual explanations — The full animated series on deep learning.'
        },
        {
          type: 'link',
          title: '3Blue1Brown: Essence of linear algebra',
          url: 'https://www.3blue1brown.com/topics/linear-algebra',
          notes: 'Visual explanations — Linear algebra as geometry: vectors, matrices, determinants, eigenvectors.'
        },
        {
          type: 'link',
          title: 'Manim Community',
          url: 'https://docs.manim.community/',
          notes: 'Visual explanations — The open-source animation library, if you want to make math animations of your own.'
        }
      ]
    }
  ]
};
